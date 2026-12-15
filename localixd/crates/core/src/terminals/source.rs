//! What a terminal's source runs, and what opening or reaching it needs (S1). Read from data
//! alone (D1): a harness's own interactive command is its definition's `terminal`, run with the
//! environment the harness runs with; a sign-in's program is what the harness's terminal method
//! says (`harnesses/sign_in.rs`), with its variables over that environment; the shell is the one
//! the composition root found in the daemon's environment, with the base set (S3) or exactly the
//! variables the client gave and its marks' over them; a command line given runs as the
//! system's plain shell runs one, unmarked, with either. Every one gets the terminal's own variables (`environment.rs`),
//! since a PTY with no terminal type draws as a dumb one.

use std::collections::BTreeMap;

use localixd_contracts::access::{AskTarget, Capability};
use localixd_contracts::acp::Error;
use localixd_contracts::ext::terminals::{COMMAND_MOST, TerminalEnvVar, TerminalSource};
use localixd_contracts::ids::HarnessId;
use serde_json::json;

use super::environment::{given, terminal_own};
use crate::access::Need;
use crate::harnesses::{HarnessEntry, Launch, Pool};

/// The terminal type every terminal's program is told: the one its screen is.
pub use localixd_vt::TERM;

/// What the `shell` source runs, as the composition root found it in the system (R6).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Shell {
    /// The person's shell started for a person: its argv, its marks' included, and the
    /// environment it starts with before its marks' variables.
    pub login: Launch,
    /// How the person's shell says its marks over whichever environment it starts with: the
    /// base set, or exactly the variables a client gave.
    pub marks: Marks,
    /// What a command line given follows to run as the system's plain shell runs one
    /// (`/bin/sh -c`), and the base environment it runs with (S3).
    pub command: Launch,
    /// The locale every terminal's program is given when its environment names none: the
    /// system's word, since one that sets none for a program outside a session needs it.
    pub locale: Option<String>,
}

/// The variables that make the person's shell say its marks (`os::Marked`'s, R6).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Marks {
    /// The variables its environment gains.
    pub set: Vec<(String, String)>,
    /// Variables of its environment handed along under another name (the name, then the one
    /// it is handed as), for its file to put back what `set` replaced.
    pub kept: Vec<(String, String)>,
}

impl Marks {
    /// `env` with the marks' variables: what `set` replaces handed along first.
    pub fn apply(&self, env: &mut BTreeMap<String, String>) {
        for (name, handed) in &self.kept {
            if let Some(value) = env.get(name).cloned() {
                env.insert(handed.clone(), value);
            }
        }
        env.extend(self.set.iter().cloned());
    }
}

/// What a source runs: its literal argv and its whole environment.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Run {
    pub(crate) argv: Vec<String>,
    pub(crate) env: BTreeMap<String, String>,
}

/// `-32602` saying why a source cannot be opened.
fn refused(reason: &str, source: &TerminalSource) -> Error {
    let harness = source.harness().map(HarnessId::as_str);
    Error::invalid_params().data(json!({ "reason": reason, "harness": harness }))
}

/// The harness of `id`, when it can run here.
fn runnable<'a>(
    pool: &'a Pool,
    id: &HarnessId,
    source: &TerminalSource,
) -> Result<(&'a HarnessEntry, &'a Launch), Error> {
    let entry = (pool.entries().iter())
        .find(|entry| &entry.summary.id == id)
        .ok_or_else(|| refused("no such harness", source))?;
    let launch = (entry.launch.as_ref()).ok_or_else(|| refused("it cannot run here", source))?;
    Ok((entry, launch))
}

/// What `source` runs: the harness's terminal command, its sign-in method's program, or
/// `shell` (a command line given, or the person's shell); with exactly the variables `env` a
/// client gave a shell, when it gave them.
///
/// # Errors
/// `-32602` with the reason: no such harness, one that cannot run here or has no terminal
/// command, a sign-in method not said (yet) or not a terminal one, no shell known, an empty
/// or too long command line, variables given for another source or not as `given` takes them.
pub(crate) fn run_of(
    source: &TerminalSource,
    env: Option<&[TerminalEnvVar]>,
    pool: &Pool,
    shell: Option<&Shell>,
) -> Result<Run, Error> {
    let (argv, mut base) = run_alone(source, pool, shell)?;
    if argv.is_empty() {
        return Err(refused("an empty command", source));
    }
    if let Some(vars) = env {
        if !matches!(source, TerminalSource::Shell { .. }) {
            return Err(refused("variables are given for a shell alone", source));
        }
        base = given(vars).map_err(|reason| refused(&reason, source))?;
    }
    if let (TerminalSource::Shell { command: None }, Some(shell)) = (source, shell) {
        shell.marks.apply(&mut base);
    }
    terminal_own(&mut base, shell.and_then(|shell| shell.locale.as_deref()));
    Ok(Run { argv, env: base })
}

/// What `source` runs and the environment its own definition gives it.
fn run_alone(
    source: &TerminalSource,
    pool: &Pool,
    shell: Option<&Shell>,
) -> Result<(Vec<String>, BTreeMap<String, String>), Error> {
    Ok(match source {
        TerminalSource::Harness { harness_id } => {
            let (entry, launch) = runnable(pool, harness_id, source)?;
            let argv = (entry.checked.terminal.clone())
                .ok_or_else(|| refused("it has no terminal command", source))?;
            (argv, launch.env.clone())
        }
        TerminalSource::SignIn {
            harness_id,
            method_id,
        } => {
            let (_, launch) = runnable(pool, harness_id, source)?;
            let methods = (pool.sign_in_methods(harness_id)).ok_or_else(|| {
                refused("it has not said how it signs in yet: start it once", source)
            })?;
            let method = (methods.iter())
                .find(|method| &method.told.id == method_id)
                .ok_or_else(|| refused("no such sign-in method", source))?;
            let program = (method.run.as_ref())
                .ok_or_else(|| refused("not a terminal sign-in method", source))?;
            let mut env = launch.env.clone();
            env.extend(program.env.iter().map(|(k, v)| (k.clone(), v.clone())));
            (program.argv.clone(), env)
        }
        TerminalSource::Shell { command } => {
            let shell = shell.ok_or_else(|| refused("no shell is known here", source))?;
            match command {
                None => (shell.login.argv.clone(), shell.login.env.clone()),
                Some(line) if line.trim().is_empty() => {
                    return Err(refused("an empty command", source));
                }
                Some(line) if line.len() > COMMAND_MOST => {
                    let reason = format!("a command line of at most {COMMAND_MOST} bytes");
                    return Err(refused(&reason, source));
                }
                Some(line) => {
                    let mut argv = shell.command.argv.clone();
                    argv.push(line.clone());
                    (argv, shell.command.env.clone())
                }
            }
        }
    })
}

/// What opening a terminal of `source` in `folder` needs, and what reaching it later needs of a
/// device that did not open it: `harness` (the access row's, `sessions.start`) for a harness's
/// command in the folder, `agents.login` for a sign-in, `terminals.shell` for a shell in the
/// folder.
#[must_use]
pub fn need_of(harness: Capability, source: &TerminalSource, folder: Option<String>) -> Need {
    let (capability, folder, harness_id) = match source {
        TerminalSource::Harness { harness_id } => (harness, folder, Some(harness_id.clone())),
        TerminalSource::SignIn { harness_id, .. } => {
            (Capability::AgentsLogin, None, Some(harness_id.clone()))
        }
        TerminalSource::Shell { .. } => (Capability::TerminalsShell, folder, None),
    };
    Need {
        capability,
        target: AskTarget {
            folder,
            harness: harness_id,
        },
    }
}
