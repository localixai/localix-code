//! What a server on this phone is made of: the pinned downloads (`pins`: an Ubuntu base system,
//! Node.js and localixd, each checked against the SHA-256 its publisher gives), the agents a
//! person may put in it, and the steps that bring one up, in order, or bring what it holds up to
//! date. The system before a server's own data is prepared once per phone (see `base`) and copied
//! into each server. Pure data: the runner takes a step and does it; nothing here touches the
//! phone.

use serde::{Deserialize, Serialize};

use super::pins;

/// The shell that links the Localix CLI localixd installed (`harnesses.installed.json` names its
/// binary, in the version it runs) as `/usr/local/bin/llx`.
macro_rules! llx_link {
    () => {
        r#"ln -sf "$(node -e 'const e=process.env;const h=e.LOCALIXD_HOME||require("os").homedir()+"/.localixd";const a=require(h+"/harnesses.installed.json").find(x=>x.id==="localix-cli");process.stdout.write(a.argv[0])')" /usr/local/bin/llx"#
    };
}

/// An agent a person may put into a server. The list is the app's data, not localixd's: localixd
/// finds each once it is installed (its adapters for Claude Code and Codex, the registry's
/// `localix-cli` for llx).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Agent {
    /// Claude Code, from npm.
    Claude,
    /// Codex, from npm.
    Codex,
    /// Localix CLI (`llx`), through localixd's registry entry `localix-cli`.
    Llx,
}

impl Agent {
    /// Every agent, in the order a person is offered them.
    pub const ALL: [Self; 3] = [Self::Claude, Self::Codex, Self::Llx];

    /// What a person reads.
    pub const fn label(self) -> &'static str {
        match self {
            Self::Claude => "Claude Code",
            Self::Codex => "Codex",
            Self::Llx => "Localix CLI",
        }
    }

    /// The shell line, run in the server's Ubuntu, that installs it or brings it up to date.
    /// Localix CLI comes from the ACP registry into localixd's own folder, off the PATH, so its
    /// binary is linked into `/usr/local/bin` too: its sign-in and the person's shell find `llx`.
    pub const fn install(self) -> &'static str {
        match self {
            Self::Claude => "npm install --global @anthropic-ai/claude-code",
            Self::Codex => "npm install --global @openai/codex",
            Self::Llx => concat!("localixd harness add localix-cli --force && ", llx_link!()),
        }
    }

    /// The shell line, run in the server's Ubuntu, that brings it to `version` (from the manifest)
    /// or, with none known, to the newest there is.
    pub fn update(self, version: Option<&str>) -> String {
        let at = version.unwrap_or("latest");
        match self {
            Self::Claude => format!("npm install --global @anthropic-ai/claude-code@{at}"),
            Self::Codex => format!("npm install --global @openai/codex@{at}"),
            Self::Llx => self.install().to_owned(),
        }
    }

    /// About how many megabytes it adds, for the note before it is chosen.
    pub const fn megabytes(self) -> u32 {
        match self {
            Self::Claude => 70,
            Self::Codex => 60,
            Self::Llx => 20,
        }
    }
}

/// One step of bringing a server up. The first four prepare the phone's shared system; the rest
/// are the server's own.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "lowercase", tag = "step", content = "agent")]
pub enum Step {
    /// Ubuntu's base system downloaded and unpacked, then its files for the phone written.
    Ubuntu,
    /// The system's own packages the agents need (libatomic for Node.js, git, curl, the
    /// certificates), from Ubuntu's archive with apt.
    Tools,
    /// Node.js unpacked into `/usr/local`.
    Node,
    /// localixd put into `/usr/local/bin`.
    Localixd,
    /// The prepared system copied into the server's own folder.
    Copy,
    /// The resolver, the certificates, the browser opener and this app's device token.
    Setup,
    /// One agent installed, with the ACP adapter localixd runs it through.
    Agent(Agent),
    /// localixd's list of harnesses read: each chosen agent must be one it can run.
    Check,
    /// `localixd serve` started and listening.
    Start,
    /// The system's own packages upgraded in the server (the person's files kept).
    #[serde(rename = "update-system")]
    UpdateSystem,
    /// Node.js of the newer pin unpacked over the server's.
    #[serde(rename = "update-node")]
    UpdateNode,
    /// localixd of the newer pin put in place of the server's, the old one kept to go back to.
    #[serde(rename = "update-localixd")]
    UpdateLocalixd,
    /// One agent brought up to date.
    #[serde(rename = "update-agent")]
    UpdateAgent(Agent),
}

impl Step {
    /// What a person reads for it.
    pub fn label(self) -> String {
        match self {
            Self::Ubuntu => "Ubuntu 24.04".to_owned(),
            Self::Tools => "System tools".to_owned(),
            Self::Node => format!("Node.js {}", major(&pins::current().node.version)),
            Self::Localixd => format!("localixd {}", pins::current().localixd.version),
            Self::Copy => "Prepared system".to_owned(),
            Self::Setup => "Settings and access".to_owned(),
            Self::Agent(agent) => agent.label().to_owned(),
            Self::Check => "Agents ready".to_owned(),
            Self::Start => "Start".to_owned(),
            Self::UpdateSystem => "System packages".to_owned(),
            Self::UpdateNode => format!("Node.js {}", pins::current().node.version),
            Self::UpdateLocalixd => format!("localixd {}", pins::current().localixd.version),
            Self::UpdateAgent(agent) => agent.label().to_owned(),
        }
    }

    /// How much of the whole it is, about in seconds on a phone, so the overall bar moves evenly.
    pub const fn weight(self) -> u32 {
        match self {
            Self::Ubuntu => 30,
            Self::Tools => 40,
            Self::Node => 45,
            Self::Localixd => 6,
            Self::Copy => 10,
            Self::Setup => 6,
            Self::Agent(Agent::Claude | Agent::Codex) => 30,
            Self::Agent(Agent::Llx) => 10,
            Self::Check => 6,
            Self::Start => 8,
            Self::UpdateSystem => 40,
            Self::UpdateNode => 20,
            Self::UpdateLocalixd => 8,
            Self::UpdateAgent(_) => 25,
        }
    }

    /// The name of its mark in the server's folder, written when it is done.
    pub fn mark(self) -> String {
        match self {
            Self::Ubuntu => "ubuntu".to_owned(),
            Self::Tools => "tools".to_owned(),
            Self::Node => "node".to_owned(),
            Self::Localixd => "localixd".to_owned(),
            Self::Copy => "copy".to_owned(),
            Self::Setup => "setup".to_owned(),
            Self::Agent(agent) => format!("agent-{}", agent_key(agent)),
            Self::Check => "check".to_owned(),
            Self::Start => "start".to_owned(),
            Self::UpdateSystem => "update-system".to_owned(),
            Self::UpdateNode => "update-node".to_owned(),
            Self::UpdateLocalixd => "update-localixd".to_owned(),
            Self::UpdateAgent(agent) => format!("update-{}", agent_key(agent)),
        }
    }

    /// What the mark holds: the pinned version, so a newer pin takes the step again; the copy's
    /// is the prepared system's key, so a new one is copied in. An update is never marked: what
    /// it brought is kept in the server's `versions.json`.
    pub fn pin(self) -> String {
        let pins = pins::current();
        match self {
            Self::Ubuntu => pins.ubuntu.file().to_owned(),
            Self::Tools => format!("tools-{}", pins.system),
            Self::Node => pins.node.file().to_owned(),
            Self::Localixd => pins.localixd.file().to_owned(),
            Self::Copy => super::base::key(),
            Self::Setup => "setup-1".to_owned(),
            Self::Agent(_) | Self::Check | Self::Start => String::new(),
            Self::UpdateSystem | Self::UpdateNode | Self::UpdateLocalixd | Self::UpdateAgent(_) => {
                String::new()
            }
        }
    }

    /// Whether it brings what a server holds up to date rather than making it.
    pub const fn updates(self) -> bool {
        matches!(
            self,
            Self::UpdateSystem | Self::UpdateNode | Self::UpdateLocalixd | Self::UpdateAgent(_)
        )
    }

    /// Whether it prepares the phone's shared system rather than one server.
    pub const fn shared(self) -> bool {
        matches!(
            self,
            Self::Ubuntu | Self::Tools | Self::Node | Self::Localixd
        )
    }
}

/// The steps that prepare the phone's shared system, in order.
pub const PREPARE: [Step; 4] = [Step::Ubuntu, Step::Tools, Step::Node, Step::Localixd];

/// Where a server's system stands when its steps are planned.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum System {
    /// The server has its system: only its own steps are left.
    Kept,
    /// The phone's prepared system is ready: it is copied in.
    Prepared,
    /// Nothing is prepared yet (or a repair checks it): it is prepared, then copied in.
    Unprepared,
}

/// An agent's key, as the page and the records name it.
pub const fn agent_key(agent: Agent) -> &'static str {
    match agent {
        Agent::Claude => "claude",
        Agent::Codex => "codex",
        Agent::Llx => "llx",
    }
}

/// The steps of a server: its system as far as it is missing, its setup, the agents in their
/// order, the check that localixd can run each, then start.
pub fn whole(agents: &[Agent], system: System) -> Vec<Step> {
    let mut steps = match system {
        System::Kept => Vec::new(),
        System::Prepared => vec![Step::Copy],
        System::Unprepared => PREPARE.into_iter().chain([Step::Copy]).collect(),
    };
    steps.push(Step::Setup);
    steps.extend(ordered(agents).into_iter().map(Step::Agent));
    steps.extend([Step::Check, Step::Start]);
    steps
}

/// The steps that add agents to a server that has the rest: each agent, the check, then start
/// again.
pub fn adding(agents: &[Agent]) -> Vec<Step> {
    let mut steps: Vec<Step> = ordered(agents).into_iter().map(Step::Agent).collect();
    steps.extend([Step::Check, Step::Start]);
    steps
}

/// The agents in the order they are offered, each once.
fn ordered(agents: &[Agent]) -> Vec<Agent> {
    Agent::ALL
        .into_iter()
        .filter(|agent| agents.contains(agent))
        .collect()
}

/// About what the system tools take from Ubuntu's archive: its package lists and the packages.
pub const TOOLS_DOWNLOAD: u64 = 30_000_000;

/// What a new server downloads before its agents, in bytes.
pub fn base_download() -> u64 {
    let pins = pins::current();
    pins.ubuntu.size + TOOLS_DOWNLOAD + pins.node.size + pins.localixd.size
}

/// A version's first number ("26" of "26.14.0").
fn major(version: &str) -> &str {
    version.split('.').next().unwrap_or(version)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_first_server_prepares_the_system_then_copies_it_with_each_agent_once() {
        let steps = whole(&[Agent::Llx, Agent::Claude, Agent::Llx], System::Unprepared);
        assert_eq!(
            steps,
            vec![
                Step::Ubuntu,
                Step::Tools,
                Step::Node,
                Step::Localixd,
                Step::Copy,
                Step::Setup,
                Step::Agent(Agent::Claude),
                Step::Agent(Agent::Llx),
                Step::Check,
                Step::Start,
            ]
        );
        assert!(steps[..4].iter().all(|step| step.shared()));
        assert!(steps[4..].iter().all(|step| !step.shared()));
    }

    #[test]
    fn a_later_server_copies_the_prepared_system_and_a_kept_one_only_starts() {
        assert_eq!(
            whole(&[Agent::Llx], System::Prepared),
            vec![
                Step::Copy,
                Step::Setup,
                Step::Agent(Agent::Llx),
                Step::Check,
                Step::Start
            ]
        );
        assert_eq!(
            whole(&[], System::Kept),
            vec![Step::Setup, Step::Check, Step::Start]
        );
    }

    #[test]
    fn adding_agents_installs_them_checks_them_and_starts_again() {
        assert_eq!(
            adding(&[Agent::Codex]),
            vec![Step::Agent(Agent::Codex), Step::Check, Step::Start]
        );
        assert_eq!(adding(&[]), vec![Step::Check, Step::Start]);
    }

    #[test]
    fn every_step_has_a_weight_and_a_distinct_mark() {
        let steps = whole(&Agent::ALL, System::Unprepared);
        let marks: std::collections::BTreeSet<String> = steps.iter().map(|s| s.mark()).collect();
        assert_eq!(marks.len(), steps.len());
        assert!(steps.iter().all(|step| step.weight() > 0));
    }

    #[test]
    fn the_base_download_and_labels_follow_the_pins() {
        assert_eq!(base_download(), 133_654_838);
        assert_eq!(Step::Node.label(), "Node.js 26");
        assert_eq!(Step::Localixd.label(), "localixd 0.13.0");
        assert_eq!(Step::Tools.pin(), "tools-2");
    }

    #[test]
    fn an_agent_is_brought_to_the_manifests_version_or_the_newest() {
        assert_eq!(
            Agent::Claude.update(Some("2.1.30")),
            "npm install --global @anthropic-ai/claude-code@2.1.30"
        );
        assert_eq!(
            Agent::Codex.update(None),
            "npm install --global @openai/codex@latest"
        );
        assert_eq!(Agent::Llx.update(Some("0.2.0")), Agent::Llx.install());
    }

    #[test]
    fn localix_cli_is_found_on_the_path() {
        // localixd puts it in its own folder; the install links it where the system's PATH looks.
        let link = "/usr/local/bin/llx";
        assert!(
            super::super::proot::PATH
                .split(':')
                .any(|dir| link.starts_with(dir))
        );
        assert!(Agent::Llx.install().ends_with(link));
        assert!(Agent::Llx.install().contains("harnesses.installed.json"));
    }

    #[test]
    fn an_update_step_reads_as_its_kind_and_is_never_marked() {
        let json = serde_json::to_string(&Step::UpdateAgent(Agent::Claude)).unwrap_or_default();
        assert_eq!(json, r#"{"step":"update-agent","agent":"claude"}"#);
        let json = serde_json::to_string(&Step::UpdateLocalixd).unwrap_or_default();
        assert_eq!(json, r#"{"step":"update-localixd"}"#);
        for step in [Step::UpdateSystem, Step::UpdateNode, Step::UpdateLocalixd] {
            assert!(step.updates() && !step.shared() && step.pin().is_empty());
        }
        assert!(!Step::Localixd.updates());
    }

    #[test]
    fn a_step_reads_as_its_kind_and_agent() {
        let json = serde_json::to_string(&Step::Agent(Agent::Codex)).unwrap_or_default();
        assert_eq!(json, r#"{"step":"agent","agent":"codex"}"#);
        let json = serde_json::to_string(&Step::Ubuntu).unwrap_or_default();
        assert_eq!(json, r#"{"step":"ubuntu"}"#);
        let json = serde_json::to_string(&Step::Copy).unwrap_or_default();
        assert_eq!(json, r#"{"step":"copy"}"#);
    }
}
