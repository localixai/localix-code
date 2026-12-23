//! A harness as the shell found it on this machine: plain data the composition root makes from its
//! definition and a check of the machine, told at boot (`Boot::harnesses`) and by every check
//! after (`ReadAnswer::Harnesses`). The pool (`harnesses.rs`) keeps them and runs them.

use std::collections::BTreeMap;

use localixd_contracts::ext::harnesses::{HarnessDetail, HarnessSummary};
use localixd_contracts::ext::sign_in::AuthFlow;

/// Keys from one object into the objects inside it, in order: how a definition names a field of
/// what its harness says.
pub type Path = Vec<String>;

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

/// A definition's rule for one terminal sign-in method; the shell leaves out each variant whose
/// least version the machine's command does not meet, or meets unknown.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SignInRule {
    /// The method's id, as the harness lists it or as this declares it.
    pub method: String,
    /// A terminal method the harness does not list, which this declares.
    pub declared: Option<Declared>,
    /// How the method as given signs in, when known.
    pub flow: Option<AuthFlow>,
    /// The other ways it signs in.
    pub variants: Vec<FlowChange>,
}

/// A declared terminal method: the harness's interactive command with these arguments.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Declared {
    /// Its name, to show.
    pub name: String,
    /// The arguments after the harness's interactive command.
    pub args: Vec<String>,
}

/// A variant: what changes in the method's program for it to sign in by `flow`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FlowChange {
    /// How it signs in.
    pub flow: AuthFlow,
    /// The arguments after the method's own.
    pub args: Vec<String>,
    /// The variables set over the method's.
    pub env: BTreeMap<String, String>,
}
