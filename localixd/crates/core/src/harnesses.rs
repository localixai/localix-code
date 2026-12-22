//! The harness pool: the harnesses the daemon knows, each started on first use, once however many
//! ask, and asked ACP v2 at its `initialize` before anything else is sent to it; what is asked
//! meanwhile waits in order. One that answers in a version the daemon does not speak (neither v2
//! nor v1, which the shell translates: `crates/localixd/src/versions.rs`) is stopped and refused
//! from then on (D3), its state `unsupported`; one that ends fails what was asked of it; one that ends
//! [`CRASHES`] times in [`CRASH_WINDOW_MS`] is not started again until [`CRASH_COOLDOWN_MS`] after
//! its last end. One that nothing holds (no request in flight, no session watched, turning or
//! asking) is stopped its idle time (`daemon.toml`'s `[harnesses] idle_minutes`, else
//! [`IDLE_MS`]) after the moment the last hold ended: one due moment armed then (E5), disarmed the
//! moment anything holds it again, and started anew on the next use. A client about to start a
//! session warms its harness (`warm.rs`): started before the `session/new` that needs it.

use std::collections::{BTreeMap, BTreeSet};

use localixd_contracts::ext::harnesses::{HarnessDetail, HarnessSummary};
use localixd_contracts::frame::AskId;
use localixd_contracts::ids::HarnessId;
use localixd_contracts::time::Now;
use serde_json::Value;

use crate::HarnessConn;

pub use sign_in::{Declared, FlowChange, SignInMethod, SignInRule, SignInRun, SignInVariant};

mod end;
mod idle;
mod refresh;
mod sign_in;
mod start;
mod states;
mod superseded;
#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    clippy::panic,
    clippy::indexing_slicing,
    reason = "test code: a broken fixture is the test's failure"
)]
mod tests;
mod warm;

/// How long a harness nothing holds keeps running when `daemon.toml` does not say: ten minutes.
pub const IDLE_MS: u64 = 10 * 60_000;
/// How long a harness process has to answer `initialize` before it is given up on (S6).
pub const INITIALIZE_MS: u64 = 30_000;
/// How long a non-turn request to a harness may wait before failing with a timeout (S6).
pub const ASK_MS: u64 = 60_000;
/// How long an interactive `auth/login` may wait for a person before timing out (S6).
pub const AUTH_ASK_MS: u64 = 10 * 60_000;
/// How many ends within [`CRASH_WINDOW_MS`] stop a harness being started for a while.
pub const CRASHES: usize = 3;
/// The window ends are counted in.
pub const CRASH_WINDOW_MS: u64 = 60_000;
/// How long after its last end a harness that keeps ending is not started.
pub const CRASH_COOLDOWN_MS: u64 = 30_000;

/// A harness the daemon knows, as the shell resolved it at boot.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HarnessEntry {
    /// What clients are told of it (`initialize`, `harnesses/list`).
    pub summary: HarnessSummary,
    /// How to start it; none when it cannot run here (missing, unsupported).
    pub launch: Option<Launch>,
    /// The folder it keeps its sessions in (`sessionsAt`), as the session index watches it;
    /// none when it names none.
    pub sessions_dir: Option<String>,
    /// What decided its state, for `_ai.localix/harnesses/list`: the command, the versions and
    /// the hints its definition gives; all `None` for one that needs no command.
    pub checked: Checked,
}

/// What a check of the machine found of a harness beyond its summary: its command, and whether
/// `harnesses/remove` takes it away.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Checked {
    /// The command, as found (a found agent's absolute path).
    pub command: Option<String>,
    /// The command as a client is told it, the shell's word: its name alone (a path names the
    /// person's home), without the extension its system runs a program by (`agent.cmd` is
    /// `agent` on Windows), so a client sees one name on every system.
    pub name: Option<String>,
    /// The version found.
    pub found: Option<String>,
    /// The version the definition was tested with.
    pub tested: Option<String>,
    /// How to install it.
    pub install: Option<String>,
    /// How to upgrade it.
    pub upgrade: Option<String>,
    /// Where to read about it.
    pub url: Option<String>,
    /// Whether `_ai.localix/harnesses/remove` takes it away: added from the registry, or a whole
    /// entry of `harnesses.toml`.
    pub removable: bool,
    /// The variables its definition sets itself (`env`, and `bind`'s paths): what a terminal
    /// sign-in adds to its command for a client (`sign_in.rs`, S3).
    pub set_env: BTreeMap<String, String>,
    /// The argv of its own interactive command (its definition's `terminal`), which a client
    /// opens in a terminal with its launch's environment (`terminals`); none, it is not opened
    /// in one.
    pub terminal: Option<Vec<String>>,
    /// Which files its launch runs (its program, and those its variables point at), as one stamp
    /// that changes when any is replaced; none when it was not read.
    pub build: Option<String>,
    /// How its terminal sign-in methods sign in, and those it declares (its definition's
    /// `signIn`, `sign_in.rs`).
    pub sign_in: Vec<SignInRule>,
}

impl HarnessEntry {
    /// The harness as `_ai.localix/harnesses/list` tells it: the command by its name, never its
    /// path (a found agent's path names the person's home folder).
    #[must_use]
    pub fn detail(&self) -> HarnessDetail {
        let checked = &self.checked;
        HarnessDetail {
            summary: self.summary.clone(),
            command: checked.name.clone(),
            found: checked.found.clone(),
            tested: checked.tested.clone(),
            install: checked.install.clone(),
            upgrade: checked.upgrade.clone(),
            url: checked.url.clone(),
            auth_methods: None,
            removable: checked.removable.then_some(true),
            terminal: (self.launch.is_some() && checked.terminal.is_some())
                .then_some(localixd_contracts::wire::True),
        }
    }
}

/// How a harness is started: its literal argv and whole environment (S3).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Launch {
    /// Its argv, the program first.
    pub argv: Vec<String>,
    /// Its whole environment.
    pub env: BTreeMap<String, String>,
}

/// What the pool waits for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Waiting {
    /// A harness's answer to `initialize`.
    Initialize(HarnessConn),
}

/// What the pool keeps due.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Due {
    /// The harness process `conn` has been held by nothing for its idle time: it is stopped.
    Idle(HarnessConn),
    /// The harness process `conn` did not answer `initialize` within [`INITIALIZE_MS`] (S6).
    Initialize(HarnessConn),
    /// A non-turn request `ask` to a harness did not receive an answer in time (S6).
    Ask(AskId),
}

/// What the pool tells the other machines.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Event {
    /// A harness answered `initialize` in v2: what was asked of it has been sent.
    Ready(HarnessId),
    /// A harness's process is gone for the daemon (it ended, failed to start, or was stopped as
    /// idle); everything asked of it has been failed, and its sessions are open in it no more.
    Ended(HarnessId),
    /// A harness was found speaking another ACP version: its state is `unsupported` now, and
    /// every client is told (`_ai.localix/harnesses/changed`).
    Unsupported(HarnessId),
    /// The harnesses were checked against the machine again: a harness found since may keep its
    /// sessions in a folder not followed yet.
    Checked,
    /// A harness did not start (its process failed, ended before it was ready, or refused
    /// `initialize`): it may have been uninstalled or broken, so the machine is checked again.
    NotStarted(HarnessId),
    /// A harness said how it signs in, other than the daemon knew: every client is told
    /// (`_ai.localix/harnesses/changed`).
    SignIn(HarnessId),
    /// A client asked for the harnesses checked again (`_ai.localix/harnesses/refresh`): a person
    /// looks at them now (a model picker opened), so what each offers is asked again too.
    Looked,
    /// The person took a harness away (`_ai.localix/harnesses/remove`): what the daemon itself
    /// ran it for (its learning) ends, so the check that follows forgets it.
    Removed(HarnessId),
}

/// A frame asked of a harness before it was ready, sent in order once it is.
#[derive(Debug)]
enum Queued {
    Request {
        ask: AskId,
        method: &'static str,
        params: Value,
    },
    Notify {
        method: &'static str,
        params: Value,
    },
}

#[derive(Debug)]
enum Phase {
    /// A process of the harness let go is still ending: this one is not started yet.
    Waiting(Vec<Queued>),
    Starting(Vec<Queued>),
    Ready,
    Stopping,
}

#[derive(Debug)]
struct Running {
    conn: HarnessConn,
    phase: Phase,
}

/// The harnesses, and the process of each that runs.
#[derive(Debug, Default)]
pub struct Pool {
    /// Changed through [`Pool::changing`] and [`Pool::entry_mut`] alone, which raise `revision`.
    entries: Vec<HarnessEntry>,
    /// Raised each time an entry may have changed ([`Pool::revision`]).
    revision: u64,
    default: Option<HarnessId>,
    /// The process that serves each harness now.
    running: BTreeMap<HarnessId, Running>,
    /// Every process not ended yet, served now or let go (stopping): its end is forgotten for
    /// one let go, which already counted as the harness's end.
    by_conn: BTreeMap<HarnessConn, HarnessId>,
    next_conn: u64,
    /// What each process not ended yet was started from, and those whose harness is another build
    /// since (`superseded.rs`).
    launched: BTreeMap<HarnessConn, superseded::Started>,
    superseded: BTreeSet<HarnessConn>,
    /// When each harness's process last ended, within [`CRASH_WINDOW_MS`] of the latest.
    exits: BTreeMap<HarnessId, Vec<Now>>,
    /// The processes whose idle stop is armed.
    idle: BTreeSet<HarnessConn>,
    /// How long a process nothing holds keeps running, in milliseconds.
    idle_ms: u64,
    shutting_down: bool,
    /// Each harness found speaking another ACP version, with the argv it was started by: a
    /// refresh keeps it `unsupported` while it is started the same way (`refresh`).
    unsupported: BTreeMap<HarnessId, Vec<String>>,
    /// The `capabilities` each harness's last `initialize` answer of this run advertised: what
    /// the daemon, its client, may ask of it (ACP: no support is inferred, every optional method
    /// is asked only of a harness that advertised it).
    capabilities: BTreeMap<HarnessId, Value>,
    /// The harnesses whose last `initialize` answer of this run says they read a session's
    /// history back without opening it.
    readers: BTreeSet<HarnessId>,
    /// The version each harness's last `initialize` answer of this run said, with the argv it
    /// was started by, for a harness whose command printed none: a check of the machine keeps
    /// it while it is started the same way (`refresh`), so the version is not lost, nor told
    /// changed, each time the machine is checked.
    said: BTreeMap<HarnessId, (Vec<String>, String)>,
    /// How each harness signs in, as its last `initialize` of this run said (`sign_in`).
    auth: BTreeMap<HarnessId, Vec<SignInMethod>>,
}

/// Whether `capabilities` (an `initialize` answer's, none when not known yet) advertise the one at
/// `path`: an object there, `{}` included, as ACP has it; `null`, a missing key or none, not.
#[must_use]
pub(crate) fn advertises(capabilities: Option<&Value>, path: &[&str]) -> bool {
    let found = capabilities.and_then(|caps| path.iter().try_fold(caps, |at, key| at.get(key)));
    found.is_some_and(Value::is_object)
}

impl Pool {
    /// A pool of `entries` whose processes nothing holds stop after [`IDLE_MS`].
    pub(crate) fn new(entries: Vec<HarnessEntry>, default: Option<HarnessId>) -> Self {
        Self {
            entries,
            default,
            idle_ms: IDLE_MS,
            next_conn: 1,
            ..Self::default()
        }
    }

    /// The same pool, its processes nothing holds stopped after `idle_ms` instead.
    #[must_use]
    pub(crate) const fn idling(mut self, idle_ms: u64) -> Self {
        self.idle_ms = idle_ms;
        self
    }

    /// Whether the daemon is ending: what its harnesses were asked fails because it stops them.
    #[must_use]
    pub const fn ending(&self) -> bool {
        self.shutting_down
    }

    /// Every harness, in the order `initialize` lists them.
    #[must_use]
    pub fn entries(&self) -> &[HarnessEntry] {
        &self.entries
    }

    /// A number that is another one once an entry was added, changed or forgotten: what is made
    /// out of the entries is made out again only then (`host/installs.rs`).
    #[must_use]
    pub(crate) const fn revision(&self) -> u64 {
        self.revision
    }

    /// One harness by id.
    #[must_use]
    pub fn entry(&self, id: &HarnessId) -> Option<&HarnessEntry> {
        self.entries.iter().find(|entry| entry.summary.id == *id)
    }

    /// The harness a session starts in when none is asked for (`harnesses.toml`'s `default`,
    /// else the first that can run).
    #[must_use]
    pub fn default_harness(&self) -> Option<&HarnessId> {
        self.default.as_ref().or_else(|| {
            self.entries
                .iter()
                .find(|entry| entry.launch.is_some())
                .map(|entry| &entry.summary.id)
        })
    }

    /// The harness a connection is the process of.
    #[must_use]
    pub fn harness_of(&self, conn: HarnessConn) -> Option<&HarnessId> {
        self.by_conn.get(&conn)
    }

    /// Whether any harness process runs, served or stopping.
    #[must_use]
    pub fn any_running(&self) -> bool {
        !self.by_conn.is_empty()
    }

    /// The process that serves `harness` now, if one runs (tests, the simulation's invariants).
    #[must_use]
    pub fn running(&self, harness: &HarnessId) -> Option<HarnessConn> {
        self.running.get(harness).map(|running| running.conn)
    }

    /// Whether `harness` said this run what it can do (its `initialize` answer).
    #[must_use]
    pub(crate) fn knows(&self, harness: &HarnessId) -> bool {
        self.capabilities.contains_key(harness)
    }

    /// Whether `harness`'s process answered `initialize` and takes requests now.
    #[must_use]
    pub fn ready(&self, harness: &HarnessId) -> bool {
        self.running
            .get(harness)
            .is_some_and(|running| matches!(running.phase, Phase::Ready))
    }

    /// Whether `harness` advertised the capability at `path` (`["session", "options"]`) in its
    /// last `initialize` answer of this run: an object there, `{}` included, as ACP has it. A
    /// harness not started this run has advertised nothing.
    #[must_use]
    pub fn advertised(&self, harness: &HarnessId, path: &[&str]) -> bool {
        advertises(self.capabilities.get(harness), path)
    }

    /// Whether `harness` reads a session's history back without opening the session
    /// (`_session/read`); none before it said what it can do this run.
    #[must_use]
    pub(crate) fn reads(&self, harness: &HarnessId) -> Option<bool> {
        (self.knows(harness)).then(|| self.readers.contains(harness))
    }

    /// The process `conn` says in its `initialize` answer whether it `reads` sessions back.
    pub(crate) fn says_it_reads(&mut self, conn: HarnessConn, reads: bool) {
        let Some(harness) = self.by_conn.get(&conn).cloned() else {
            return;
        };
        if reads {
            self.readers.insert(harness);
        } else {
            self.readers.remove(&harness);
        }
    }

    /// The entries, to change: they count as changed from here on.
    const fn changing(&mut self) -> &mut Vec<HarnessEntry> {
        self.revision = self.revision.wrapping_add(1);
        &mut self.entries
    }

    fn entry_mut(&mut self, id: &HarnessId) -> Option<&mut HarnessEntry> {
        self.changing()
            .iter_mut()
            .find(|entry| entry.summary.id == *id)
    }
}
