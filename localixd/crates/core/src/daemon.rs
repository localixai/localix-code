//! The daemon itself, for the person who manages the machine: `_ai.localix/daemon/info` (its
//! facts, read anew by the shell at each ask), `_ai.localix/daemon/restart` (the same program run
//! again in the same process once the turns in flight are done) and `_ai.localix/daemon/logs` with
//! `_ai.localix/daemon/logs/follow` (the last lines of its own log, and each line from now on as
//! `_ai.localix/daemon/log`). Only a device with `devices.manage` reaches them (the rows in
//! `contracts::protocol::access`).
//!
//! A restart reuses the stop: the core answers, refuses every new `session/prompt`, waits for the
//! turns in flight at most [`RESTART_GRACE_SECONDS`] (one deadline, E5), then shuts down as on
//! [`Input::Shutdown`](crate::Input::Shutdown) (harnesses stopped, the store's writes answered);
//! the shell sees [`Core::restarting`](crate::Core::restarting) once the core has ended and runs
//! its program again in place. A stop asked meanwhile wins: the daemon ends and does not come back.
//!
//! Following is by event, never a poll: while any connection follows, the core asks the shell for
//! each line its logger writes ([`Effect::FollowLog`](crate::Effect::FollowLog)), which come back
//! as [`Input::Logged`](crate::Input::Logged) and go to the followers alone, while their device may
//! manage devices. Nothing on that path
//! logs, so a line told never writes another.

use std::collections::BTreeSet;

use localixd_contracts::access::{Capability, Decision};
use localixd_contracts::acp::Error;
use localixd_contracts::ext::Bare;
use localixd_contracts::ext::daemon::{
    DaemonInfoResult, DaemonLog, DaemonLogsFollowParams, DaemonLogsParams, DaemonLogsResult,
    LOG_LINES_DEFAULT, RESTART_GRACE_SECONDS,
};
use localixd_contracts::ext::machine::DaemonInfo;
use localixd_contracts::ext::notifications::{DaemonLogNote, Notify};
use localixd_contracts::meta::LOCALIX_PROTOCOL;
use localixd_contracts::wire::{Count, OpenKind};
use serde_json::{Value, json};

use crate::access::internal_details;
use crate::access::touches::{Touched, Touches};
use crate::files::given;
use crate::io::{LogAsk, ReadAnswer, ReadCall};
use crate::machine::{self, Caller, HarnessCaller, Machine, Reply};
use crate::route::{Family, Parsed, params};
use crate::{ConnId, Effect, HarnessConn, Level, Log, World};

pub mod lines;

#[cfg(test)]
mod tests;

/// A client's request of the daemon itself.
#[derive(Debug, PartialEq)]
pub enum Call {
    /// `_ai.localix/daemon/info`.
    Info(Bare),
    /// `_ai.localix/daemon/restart`.
    Restart(Bare),
    /// `_ai.localix/daemon/logs`.
    Logs(DaemonLogsParams),
    /// `_ai.localix/daemon/logs/follow`.
    LogsFollow(DaemonLogsFollowParams),
}

impl Family for Call {
    fn parse(method: &str, given: Value) -> Parsed<Self> {
        let given = self::given(given);
        Parsed::Mine(match method {
            "_ai.localix/daemon/info" => params(given).map(Self::Info),
            "_ai.localix/daemon/restart" => params(given).map(Self::Restart),
            "_ai.localix/daemon/logs" => params(given).map(Self::Logs),
            "_ai.localix/daemon/logs/follow" => params(given).map(Self::LogsFollow),
            _ => return Parsed::Other(given),
        })
    }

    fn method(&self) -> &'static str {
        match self {
            Self::Info(_) => "_ai.localix/daemon/info",
            Self::Restart(_) => "_ai.localix/daemon/restart",
            Self::Logs(_) => "_ai.localix/daemon/logs",
            Self::LogsFollow(_) => "_ai.localix/daemon/logs/follow",
        }
    }
}

/// None of them names a session, a folder or a harness: the gate reads the row's capability alone.
impl Touches for Call {
    fn touches(&self) -> Touched<'_> {
        match self {
            Self::Info(_) | Self::Restart(_) | Self::Logs(_) | Self::LogsFollow(_) => {
                Touched::NOTHING
            }
        }
    }
}

/// What the daemon's family waits for: the shell's read of its facts or of its log.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Waiting {
    /// Its facts, for `_ai.localix/daemon/info`.
    Info(Caller),
    /// Its log's last lines, for `_ai.localix/daemon/logs`.
    Logs(Caller),
}

/// What the daemon's family keeps due.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Due {
    /// A restart's wait for the turns in flight is over: it shuts down with them.
    Grace,
}

/// Whether this daemon can restart itself, as the shell that runs it knows.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Restart {
    /// It can: the shell runs its program again in its process once the core has ended.
    Replaces,
    /// It cannot, and why, as a client is told.
    Refused(&'static str),
}

impl Default for Restart {
    fn default() -> Self {
        Self::Refused("only `localixd serve` restarts itself")
    }
}

/// The daemon itself: whether it can restart, whether it is, and who follows its log.
#[derive(Debug, Default)]
pub struct Daemon {
    restart: Restart,
    restarting: bool,
    following: BTreeSet<ConnId>,
}

impl Daemon {
    /// Restarts as `restart` says from now on.
    pub(crate) fn can_restart(&mut self, restart: Restart) {
        self.restart = restart;
    }

    /// Whether a restart was asked and not withdrawn by a stop.
    #[must_use]
    pub const fn restarting(&self) -> bool {
        self.restarting
    }

    /// A stop was asked during a restart: the daemon ends and is not run again.
    pub(crate) fn forget_restart(&mut self, world: &mut World) {
        if std::mem::take(&mut self.restarting) {
            world.disarm(&machine::Due::Daemon(Due::Grace));
            world.log(Log::new(Level::Info, "daemon.restart_withdrawn"));
        }
    }

    fn restart(&mut self, world: &mut World, from: Caller) {
        if let Restart::Refused(reason) = self.restart {
            let error = Error::invalid_request().data(json!({ "reason": reason }));
            return world.answer(from.conn, from.req, Err(error));
        }
        world.answer_with(from.conn, from.req, &Bare::default());
        if self.restarting || world.shutting_down() {
            return;
        }
        self.restarting = true;
        world.log(Log::new(Level::Info, "daemon.restarting"));
        let grace = std::time::Duration::from_secs(RESTART_GRACE_SECONDS);
        world.arm(world.now().after(grace), machine::Due::Daemon(Due::Grace));
    }

    fn follow(&mut self, world: &mut World, conn: ConnId, on: bool) {
        let was = !self.following.is_empty();
        if on {
            self.following.insert(conn);
        } else {
            self.following.remove(&conn);
        }
        let is = !self.following.is_empty();
        if was != is {
            world.out.push(Effect::FollowLog(is));
        }
    }

    /// Lines the daemon's logger wrote, told to every follower whose device may still manage
    /// devices (its grant read anew, S1: a follow outlives the call that asked for it); `missed`
    /// were written but not kept for them. Logs nothing: a line told must not write another.
    pub(crate) fn logged(&self, world: &mut World, written: &[String], missed: u64) {
        let may = |conn: &ConnId| {
            world.peers().get(*conn).is_some_and(|peer| {
                peer.grant().decisions.of(Capability::DevicesManage) != Decision::Deny
            })
        };
        let hearers: Vec<ConnId> = self.following.iter().copied().filter(may).collect();
        if hearers.is_empty() {
            return;
        }
        let told = DaemonLog {
            entries: written
                .iter()
                .map(|line| OpenKind::Known(lines::entry(line)))
                .collect(),
            missed: (missed > 0).then(|| Count::new(missed).ok()).flatten(),
        };
        world.tell(hearers, DaemonLogNote::NAME, &told);
    }

    fn answered_info(&self, world: &mut World, reply: Reply) -> Result<Value, Error> {
        let facts = match reply {
            Reply::Read(ReadAnswer::Daemon(Ok(facts))) => *facts,
            Reply::Read(ReadAnswer::Daemon(Err(why))) => {
                world.log(Log::new(Level::Warn, "daemon.facts_unread").with("error", why.as_str()));
                return Err(internal_details("the facts were not read"));
            }
            Reply::Rpc(_) | Reply::Store(_) | Reply::Read(_) | Reply::Git(_) => {
                return Err(Error::internal_error().data("no daemon facts"));
            }
        };
        let result = DaemonInfoResult {
            daemon: running(world)?,
            protocol: Count::new(u64::from(LOCALIX_PROTOCOL))
                .map_err(|_out_of_range| Error::internal_error())?,
            pid: facts.pid,
            folder: facts.folder,
            log_file: facts.log_file,
            socket: facts.socket,
            tcp: facts.tcp,
            store: facts.store,
            link: facts.link,
            program: facts.program,
            restartable: matches!(self.restart, Restart::Replaces),
            meta: None,
        };
        world.serialized(&result)
    }
}

/// The log's last lines as the answer to `_ai.localix/daemon/logs`.
fn answered_logs(world: &mut World, reply: Reply) -> Result<Value, Error> {
    let tail = match reply {
        Reply::Read(ReadAnswer::Log(Ok(tail))) => tail,
        Reply::Read(ReadAnswer::Log(Err(why))) => {
            world.log(Log::new(Level::Warn, "daemon.log_unread").with("error", why.as_str()));
            let error = internal_details("the log was not read");
            return Err(error);
        }
        Reply::Rpc(_) | Reply::Store(_) | Reply::Read(_) | Reply::Git(_) => {
            return Err(Error::internal_error().data("no log read"));
        }
    };
    let result = DaemonLogsResult {
        entries: tail.entries.into_iter().map(OpenKind::Known).collect(),
        file: tail.file,
        meta: None,
    };
    world.serialized(&result)
}

/// The daemon's version, start and uptime, as `_ai.localix/machine/info` and
/// `_ai.localix/daemon/info` both say them.
///
/// # Errors
/// `-32603` when the clock gave no start (a wall clock past the year 9999).
pub(crate) fn running(world: &World) -> Result<DaemonInfo, Error> {
    let started_at = world.started_at().ok_or_else(Error::internal_error)?;
    let uptime = Count::new(world.now().as_millis() / 1000)
        .map_err(|_out_of_range| Error::internal_error())?;
    Ok(DaemonInfo {
        version: world.version().to_owned(),
        started_at,
        uptime_seconds: uptime,
    })
}

impl Machine for Daemon {
    type Call = Call;
    type Note = machine::Unfilled;
    type Waiting = Waiting;
    type Due = Due;
    type HarnessCall = machine::Unfilled;
    type HarnessNote = machine::Unfilled;

    fn call(&mut self, world: &mut World, from: Caller, call: Call) {
        match call {
            Call::Info(_) => {
                world.read(
                    ReadCall::Daemon,
                    machine::Waiting::Daemon(Waiting::Info(from)),
                );
            }
            Call::Restart(_) => self.restart(world, from),
            Call::Logs(asked) => {
                let lines = asked.lines.map_or(LOG_LINES_DEFAULT, u64::from);
                let ask = LogAsk {
                    lines: usize::try_from(lines).unwrap_or(usize::MAX),
                    least: asked.level,
                };
                world.read(
                    ReadCall::Log(ask),
                    machine::Waiting::Daemon(Waiting::Logs(from)),
                );
            }
            Call::LogsFollow(asked) => {
                self.follow(world, from.conn, asked.on);
                world.answer_with(from.conn, from.req, &Bare::default());
            }
        }
    }

    fn note(&mut self, _world: &mut World, _conn: ConnId, _note: machine::Unfilled) {}

    fn harness_call(&mut self, _world: &mut World, _from: HarnessCaller, _: machine::Unfilled) {}

    fn harness_note(&mut self, _world: &mut World, _conn: HarnessConn, _: machine::Unfilled) {}

    fn answered(&mut self, world: &mut World, waiting: Waiting, reply: Reply) {
        let (from, answer) = match waiting {
            Waiting::Info(from) => (from, self.answered_info(world, reply)),
            Waiting::Logs(from) => (from, answered_logs(world, reply)),
        };
        world.answer(from.conn, from.req, answer);
    }

    fn due(&mut self, world: &mut World, due: Due) {
        match due {
            Due::Grace => {
                if self.restarting && !world.shutting_down() {
                    world.log(Log::new(Level::Warn, "daemon.restart_grace_over"));
                    world.shut_down();
                }
            }
        }
    }

    fn event(&mut self, _world: &mut World, _event: &machine::Event) {}

    fn closed(&mut self, world: &mut World, conn: ConnId) {
        self.follow(world, conn, false);
    }
}
