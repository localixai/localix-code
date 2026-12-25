//! What a server on this phone is made of: its system (Ubuntu, its tools and Node.js, made ready on
//! a computer), localixd, this app's access, Localix CLI, and the steps that bring one up, in order.
//! The first two are downloaded unless this build carries them. Which other agents work in it is localixd's to
//! know and install, once it runs. Pure data: the runner takes a step and does it; nothing here
//! touches the phone.

use serde::Serialize;

use super::pins;

/// One step of bringing a server up.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "lowercase", tag = "step")]
pub enum Step {
    /// The system downloaded, unless this build carries it, and unpacked into the server's folder.
    System,
    /// localixd put into it, or brought to the one this app names; downloaded as the system is.
    Localixd,
    /// The resolver, the certificates, the browser opener and this app's device token.
    Setup,
    /// Localix CLI, the agent that comes in the system, put where localixd keeps its own.
    Cli,
    /// `localixd serve` started and listening.
    Start,
}

impl Step {
    /// What a person reads for it.
    pub fn label(self) -> &'static str {
        match self {
            Self::System => "Linux",
            Self::Localixd => "Localix engine",
            Self::Setup => "Private access",
            Self::Cli => "Localix CLI",
            Self::Start => "Start",
        }
    }

    /// How much of the whole it is, about in seconds on a phone, so the overall bar moves evenly:
    /// about forty of the system's are its download, where this build does not carry it.
    pub const fn weight(self) -> u32 {
        match self {
            Self::System if pins::CARRIED => 15,
            Self::System => 55,
            Self::Localixd if pins::CARRIED => 1,
            Self::Localixd => 5,
            Self::Setup => 3,
            Self::Cli => 2,
            Self::Start => 3,
        }
    }

    /// The name of its mark in the server's folder, written when it is done.
    pub fn mark(self) -> String {
        match self {
            Self::System => "system".to_owned(),
            Self::Localixd => "localixd".to_owned(),
            Self::Setup => "setup".to_owned(),
            Self::Cli => "agent-llx".to_owned(),
            Self::Start => "start".to_owned(),
        }
    }

    /// What the mark holds: what the step brought.
    pub fn pin(self) -> String {
        match self {
            Self::System => format!(
                "ubuntu-{}-node-{}-{}",
                pins::UBUNTU,
                pins::NODE,
                pins::REVISION
            ),
            Self::Localixd => pins::LOCALIXD.to_owned(),
            Self::Setup => "1".to_owned(),
            Self::Cli | Self::Start => String::new(),
        }
    }

    /// Whether a mark holding `kept` says it is done. The system is once it was unpacked at all: it
    /// is the person's from then on, with what they installed into it, and a newer app never
    /// unpacks its own over it (Repair does, when they ask). localixd's is done at this app's
    /// version alone, so a newer app brings a newer one in.
    pub fn done_by(self, kept: &str) -> bool {
        match self {
            Self::System | Self::Cli => true,
            Self::Localixd | Self::Setup => kept == self.pin(),
            Self::Start => false,
        }
    }
}

/// What a step that did not fail came to.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Taken {
    /// It brought what it is pinned to.
    Whole,
    /// It could not now, and the server does with what it has: the next start takes it again.
    Later,
}

/// The steps of a server, in order. Those done already are passed over as they come.
pub const WHOLE: [Step; 5] = [
    Step::System,
    Step::Localixd,
    Step::Setup,
    Step::Cli,
    Step::Start,
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_step_has_a_weight_and_a_distinct_mark() {
        let marks: std::collections::BTreeSet<String> = WHOLE.iter().map(|s| s.mark()).collect();
        assert_eq!(marks.len(), WHOLE.len());
        assert!(WHOLE.iter().all(|step| step.weight() > 0));
    }

    #[test]
    fn a_newer_app_brings_its_localixd_in_and_leaves_the_persons_system_alone() {
        assert!(Step::System.done_by("ubuntu-24.04.1-node-20.0.0-1"));
        assert!(Step::Localixd.done_by(pins::LOCALIXD));
        assert!(!Step::Localixd.done_by("0.1.0"));
        assert!(!Step::Start.done_by(""), "a start is always taken");
    }

    #[test]
    fn a_step_reads_as_its_kind() {
        let json = serde_json::to_string(&Step::Cli).unwrap_or_default();
        assert_eq!(json, r#"{"step":"cli"}"#);
    }
}
