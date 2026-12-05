//! What is newer for one server and when it is brought in: each layer it holds against the pins
//! the app takes now and the manifest's agents and `min`s; the steps that bring the chosen layers
//! in; whether that happens now, when the server is next idle, at its next start, or not until the
//! person taps; and how often the manifest is looked for. Pure: the updater does what this says.

use std::collections::BTreeSet;

use serde::Serialize;

use super::manifest::Manifest;
use super::version::{below, newer};
use crate::local::held::Held;
use crate::local::pins::Pins;
use crate::local::plan::{Agent, Step, agent_key};

/// The least time between two looks for the manifest that the app makes on its own.
pub const EVERY: u64 = 6 * 60 * 60;

/// A layer of a server.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Layer {
    /// The system's own packages.
    System,
    /// Node.js.
    Node,
    /// localixd.
    Localixd,
    /// An agent.
    Agent,
}

/// One layer that has a newer version.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Available {
    /// Which layer.
    pub layer: Layer,
    /// The agent, for an agent's layer.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub agent: Option<Agent>,
    /// What the server holds, when known.
    pub from: Option<String>,
    /// The newer version.
    pub to: String,
    /// Whether what it holds is below the lowest safe version.
    pub urgent: bool,
    /// Whether this version was tried on the server and taken back (localixd).
    pub refused: bool,
}

/// What is newer for one server.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Offer {
    /// Each layer with a newer version, in the order they are brought in.
    pub layers: Vec<Available>,
    /// Whether any of them is urgent.
    pub urgent: bool,
}

/// What is newer for a server that holds `held` and has `agents`, against `pins` and `manifest`.
pub fn offer(
    held: &Held,
    pins: &Pins,
    manifest: Option<&Manifest>,
    agents: &BTreeSet<Agent>,
) -> Offer {
    let mut layers = Vec::new();
    let mut add = |layer, agent, from: Option<&String>, to: &str, min: Option<&String>| {
        let urgent = below(from.map(String::as_str), min.map(String::as_str));
        if urgent || from.is_none_or(|from| newer(to, from)) {
            layers.push(Available {
                layer,
                agent,
                from: from.cloned(),
                to: to.to_owned(),
                urgent,
                refused: false,
            });
        }
    };
    let min = |pick: fn(&Manifest) -> Option<&String>| manifest.and_then(pick);
    add(
        Layer::System,
        None,
        held.system.as_ref(),
        &pins.system,
        min(|m| m.system.min.as_ref()),
    );
    add(
        Layer::Node,
        None,
        held.node.as_ref(),
        &pins.node.version,
        min(|m| m.node.min.as_ref()),
    );
    add(
        Layer::Localixd,
        None,
        held.localixd.as_ref(),
        &pins.localixd.version,
        min(|m| m.localixd.min.as_ref()),
    );
    for &agent in agents {
        let Some(release) = manifest.and_then(|m| m.agents.get(agent_key(agent))) else {
            continue;
        };
        if let Some(from) = held.agents.get(&agent) {
            add(
                Layer::Agent,
                Some(agent),
                Some(from),
                &release.version,
                release.min.as_ref(),
            );
        }
    }
    for available in &mut layers {
        available.refused = available.layer == Layer::Localixd
            && held
                .refused
                .as_ref()
                .is_some_and(|r| r.version == available.to);
    }
    Offer {
        urgent: layers.iter().any(|layer| layer.urgent),
        layers,
    }
}

/// What a person or the updater chose to bring in.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Choice {
    /// Every layer offered.
    All,
    /// The system: its packages and Node.js.
    System,
    /// localixd.
    Localixd,
    /// One agent, to the manifest's version or, with none, the newest there is.
    Agent(Agent),
}

impl Choice {
    /// Reads the page's word: `all`, `system`, `localixd` or an agent's key.
    pub fn of(word: &str) -> Option<Self> {
        match word {
            "all" => Some(Self::All),
            "system" => Some(Self::System),
            "localixd" => Some(Self::Localixd),
            other => Agent::ALL
                .into_iter()
                .find(|agent| agent_key(*agent) == other)
                .map(Self::Agent),
        }
    }
}

/// The steps that bring `choice` in from `offer`: the system first, the agents, then localixd
/// last, so the start that follows is the new localixd's trial. The updater on its own (`manual`
/// false) leaves out a localixd that was taken back; a person's tap tries it again. A server that
/// was running starts again (`restart`).
pub fn steps(offer: &Offer, choice: Choice, manual: bool, restart: bool) -> Vec<Step> {
    let chosen = |available: &Available| match choice {
        Choice::All => true,
        Choice::System => matches!(available.layer, Layer::System | Layer::Node),
        Choice::Localixd => available.layer == Layer::Localixd,
        Choice::Agent(agent) => available.agent == Some(agent),
    };
    let mut steps: Vec<Step> = offer
        .layers
        .iter()
        .filter(|available| chosen(available) && (manual || !available.refused))
        .map(|available| match (available.layer, available.agent) {
            (Layer::System, _) => Step::UpdateSystem,
            (Layer::Node, _) => Step::UpdateNode,
            (Layer::Localixd, _) => Step::UpdateLocalixd,
            (Layer::Agent, agent) => Step::UpdateAgent(agent.unwrap_or(Agent::Llx)),
        })
        .collect();
    if let Choice::Agent(agent) = choice
        && manual
        && steps.is_empty()
    {
        steps.push(Step::UpdateAgent(agent));
    }
    steps.sort_by_key(|step| match step {
        Step::UpdateSystem => 0,
        Step::UpdateNode => 1,
        Step::UpdateAgent(_) => 2,
        _ => 3,
    });
    if restart && !steps.is_empty() {
        steps.push(Step::Start);
    }
    steps
}

/// What a server is doing, as far as an update cares.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Activity {
    /// `localixd serve` runs: a turn may be in flight.
    Running,
    /// Stopped or failed: nothing runs.
    Idle,
    /// Being installed, started or stopped.
    Busy,
}

/// When the chosen steps are taken.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum When {
    /// Now; a running server is stopped first and started after (`restart`).
    Now {
        /// Whether it is stopped and started again.
        restart: bool,
    },
    /// When the running server has no turn in flight: localixd itself retires then.
    AtIdle,
    /// Before the server's next start.
    AtStart,
    /// Not on its own: the person taps.
    Not,
}

/// When steps are taken: a person's tap now (a running server stopped first); on its own, with
/// automatic updates on, a running server's when it is idle and a stopped one's at its next start.
pub fn when(auto: bool, manual: bool, activity: Activity, any: bool) -> When {
    match (any, activity, manual, auto) {
        (false, _, _, _) | (_, Activity::Busy, _, _) | (_, _, false, false) => When::Not,
        (true, Activity::Running, true, _) => When::Now { restart: true },
        (true, Activity::Idle, true, _) => When::Now { restart: false },
        (true, Activity::Running, false, true) => When::AtIdle,
        (true, Activity::Idle, false, true) => When::AtStart,
    }
}

/// Whether the app looks for the manifest on its own now, `last` being when it last did (in
/// seconds since the epoch): never before, or [`EVERY`] since, or the clock was set back.
pub fn due(last: Option<u64>, now: u64) -> bool {
    last.is_none_or(|last| now < last || now - last >= EVERY)
}

#[cfg(test)]
#[path = "offer_tests.rs"]
mod tests;
