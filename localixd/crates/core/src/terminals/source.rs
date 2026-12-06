//! What a terminal's source runs, and what opening or reaching it needs (S1). Read from data
//! alone (D1): a harness's own interactive command is its definition's `terminal`, run with the
//! environment the harness runs with; a sign-in's program is what the harness's terminal method
//! says (`harnesses/sign_in.rs`), with its variables over that environment; the shell is the one
//! the composition root found in the daemon's environment, with the base set (S3). Every one
//! gets `TERM`, since a PTY with no terminal type draws as a dumb one.

use std::collections::BTreeMap;

use localixd_contracts::access::{AskTarget, Capability};
use localixd_contracts::acp::Error;
use localixd_contracts::ext::terminals::TerminalSource;
use localixd_contracts::ids::HarnessId;
use serde_json::json;

use crate::access::Need;
use crate::harnesses::{HarnessEntry, Launch, Pool};

/// The terminal type every terminal's program is told.
pub const TERM: &str = "xterm-256color";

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
/// `shell`.
///
/// # Errors
/// `-32602` with the reason: no such harness, one that cannot run here or has no terminal
/// command, a sign-in method not said (yet) or not a terminal one, no shell known.
pub(crate) fn run_of(
    source: &TerminalSource,
    pool: &Pool,
    shell: Option<&Launch>,
) -> Result<Run, Error> {
    let (argv, mut env) = match source {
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
            let methods = (pool.auth_methods(harness_id)).ok_or_else(|| {
                refused("it has not said how it signs in yet: start it once", source)
            })?;
            let method = (methods.iter())
                .find(|method| &method.id == method_id)
                .ok_or_else(|| refused("no such sign-in method", source))?;
            let program = (method.terminal.as_ref())
                .ok_or_else(|| refused("not a terminal sign-in method", source))?;
            let mut env = launch.env.clone();
            for variable in &program.env {
                env.insert(variable.name.clone(), variable.value.clone());
            }
            let argv = std::iter::once(program.command.clone())
                .chain(program.args.iter().cloned())
                .collect();
            (argv, env)
        }
        TerminalSource::Shell => {
            let shell = shell.ok_or_else(|| refused("no shell is known here", source))?;
            (shell.argv.clone(), shell.env.clone())
        }
    };
    if argv.is_empty() {
        return Err(refused("an empty command", source));
    }
    env.insert("TERM".to_owned(), TERM.to_owned());
    Ok(Run { argv, env })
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
        TerminalSource::Shell => (Capability::TerminalsShell, folder, None),
    };
    Need {
        capability,
        target: AskTarget {
            folder,
            harness: harness_id,
        },
    }
}
