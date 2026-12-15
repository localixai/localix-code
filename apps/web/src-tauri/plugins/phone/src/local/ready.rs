//! What makes a server's agents ready before it is said to run, as pure decisions. localixd runs
//! Claude Code and Codex through their ACP adapters, which on its own it installs only after it
//! starts (in the background, so a server read as running before its agents were there); here
//! each adapter is installed with its agent, at the version the registry lists, as localixd keeps
//! it. Before every start that follows a change, localixd's own list of harnesses is read and each
//! chosen agent must be one it can run, or the start stops with why. The runner does the I/O.

use std::time::{Duration, SystemTime};

use serde::Deserialize;

use super::plan::{Agent, Step};

/// localixd's registry as it keeps it, inside a server's system.
pub const REGISTRY: &str = "root/.localixd/registry.cache.json";

/// How old the kept registry may be before it is read again: localixd's own bound, so an adapter
/// installed here is the version localixd would keep, and its start installs nothing more.
pub const REGISTRY_MAX_AGE: Duration = Duration::from_secs(3600);

/// localixd's command that reads the registry again and keeps it.
pub const READ_REGISTRY: &str = "localixd harness available";

/// localixd's command that lists the harnesses it can run, as JSON.
pub const LIST: &str = "localixd harnesses --json";

/// The harness localixd runs an agent as.
pub const fn harness(agent: Agent) -> &'static str {
    match agent {
        Agent::Claude => "claude-acp",
        Agent::Codex => "codex-acp",
        Agent::Llx => "localix-cli",
    }
}

/// The npm package of the ACP adapter localixd runs an agent through, when it needs one.
pub const fn adapter(agent: Agent) -> Option<&'static str> {
    match agent {
        Agent::Claude => Some("@agentclientprotocol/claude-agent-acp"),
        Agent::Codex => Some("@agentclientprotocol/codex-acp"),
        Agent::Llx => None,
    }
}

/// The agent's own npm package, when it comes from npm.
const fn package(agent: Agent) -> Option<&'static str> {
    match agent {
        Agent::Claude => Some("@anthropic-ai/claude-code"),
        Agent::Codex => Some("@openai/codex"),
        Agent::Llx => None,
    }
}

/// The version the kept registry lists for harness `id`.
pub fn registry_version(text: &str, id: &str) -> Option<String> {
    #[derive(Deserialize)]
    struct Kept {
        entries: Vec<Entry>,
    }
    #[derive(Deserialize)]
    struct Entry {
        id: String,
        version: String,
    }
    let kept: Kept = serde_json::from_str(text).ok()?;
    kept.entries
        .into_iter()
        .find(|entry| entry.id == id)
        .map(|entry| entry.version)
}

/// Whether a registry kept at `written` is fresh at `now`.
pub fn registry_fresh(written: Option<SystemTime>, now: SystemTime) -> bool {
    written
        .and_then(|written| now.duration_since(written).ok())
        .is_some_and(|age| age <= REGISTRY_MAX_AGE)
}

/// The shell line that installs `agent` with its adapter (at `version` when the registry gave
/// one), in one npm run.
pub fn install_line(agent: Agent, version: Option<&str>) -> String {
    let (Some(package), Some(adapter)) = (package(agent), adapter(agent)) else {
        return agent.install().to_owned();
    };
    let adapter = match version {
        Some(version) => format!("{adapter}@{version}"),
        None => adapter.to_owned(),
    };
    format!("npm install --global --no-audit --no-fund {package} {adapter}")
}

/// Whether localixd's list (`localixd harnesses --json`) holds every agent of `agents` as one it
/// can run (ready, or older than it was tested with); else why not, for each that is not.
pub fn unready(listed: &str, agents: &[Agent]) -> Result<(), String> {
    #[derive(Deserialize)]
    struct Listed {
        id: String,
        state: State,
    }
    #[derive(Deserialize)]
    struct State {
        kind: String,
        command: Option<String>,
    }
    // Only the list is read: a line the command wrote to its errors may come before it.
    let list = match (listed.find('['), listed.rfind(']')) {
        (Some(start), Some(end)) if start < end => &listed[start..=end],
        _ => listed,
    };
    let listed: Vec<Listed> = match serde_json::from_str(list) {
        Ok(listed) => listed,
        Err(_) if agents.is_empty() => return Ok(()),
        Err(_) => {
            let said = listed.trim().lines().last().unwrap_or("nothing");
            return Err(format!("localixd did not list its agents: {said}"));
        }
    };
    let whys: Vec<String> = agents
        .iter()
        .filter_map(|&agent| {
            let found = listed.iter().find(|entry| entry.id == harness(agent));
            let why = match found.map(|entry| &entry.state) {
                None => "it does not list it".to_owned(),
                Some(state) if state.kind == "ready" || state.kind == "outdated" => return None,
                Some(State {
                    command: Some(command),
                    ..
                }) => format!("it needs {command}"),
                Some(state) => format!("it is {}", state.kind),
            };
            Some(format!("localixd cannot run {} yet: {why}", agent.label()))
        })
        .collect();
    if whys.is_empty() {
        Ok(())
    } else {
        Err(whys.join("; "))
    }
}

/// `plan` with the agents checked just before its start, when it starts and has no check yet:
/// an update's plan comes from elsewhere and is checked the same.
pub fn checked(mut plan: Vec<Step>) -> Vec<Step> {
    if !plan.contains(&Step::Check)
        && let Some(at) = plan.iter().position(|step| *step == Step::Start)
    {
        plan.insert(at, Step::Check);
    }
    plan
}

/// Whether a step is passed over: one marked done is (its pin is the same), but the check is
/// taken again whenever a step before it in the run was taken, and start and the updates always.
pub const fn passed_over(step: Step, done: bool, changed: bool) -> bool {
    match step {
        Step::Check => done && !changed,
        Step::Start
        | Step::UpdateSystem
        | Step::UpdateNode
        | Step::UpdateLocalixd
        | Step::UpdateAgent(_) => false,
        _ => done,
    }
}

#[cfg(test)]
#[path = "ready_tests.rs"]
mod tests;
