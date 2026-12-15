//! Whether a call's target is inside what a device was granted: its folders by whole path
//! components as the grant's system writes them (`PathFlavor`), its harnesses by id. Lexical: the
//! folders compared are the real paths the daemon read at the edge (S2).

use super::{AskTarget, Capability, Decision, DeviceGrant};

impl Capability {
    /// The capability as the wire and `access.toml` name it.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::SessionsRead => "sessions.read",
            Self::SessionsPrompt => "sessions.prompt",
            Self::SessionsApprove => "sessions.approve",
            Self::SessionsCancel => "sessions.cancel",
            Self::SessionsStart => "sessions.start",
            Self::SessionsConfigure => "sessions.configure",
            Self::SessionsDelete => "sessions.delete",
            Self::FsBrowse => "fs.browse",
            Self::FilesRead => "files.read",
            Self::FilesWrite => "files.write",
            Self::GitWrite => "git.write",
            Self::UsageRead => "usage.read",
            Self::AgentsLogin => "agents.login",
            Self::McpLocal => "mcp.local",
            Self::TerminalsShell => "terminals.shell",
            Self::ComputerUse => "computer.use",
            Self::ComputerLocked => "computer.locked",
            Self::DaemonUpdate => "daemon.update",
            Self::DevicesManage => "devices.manage",
            Self::AccountManage => "account.manage",
        }
    }
}

impl DeviceGrant {
    /// Whether what a call touches is inside the device's folders and harnesses.
    #[must_use]
    pub fn reaches(&self, target: &AskTarget) -> bool {
        if let (Some(folder), Some(folders)) = (&target.folder, &self.folders)
            && !folders.iter().any(|outer| self.paths.within(folder, outer))
        {
            return false;
        }
        match (&target.harness, &self.harnesses) {
            (Some(harness), Some(harnesses)) => harnesses.contains(harness),
            _ => true,
        }
    }

    /// The decision for one capability on one target: the device's decision,
    /// refused when a scoped capability reaches outside its folders or harnesses.
    #[must_use]
    pub fn decide(&self, capability: Capability, target: &AskTarget) -> Decision {
        let decision = self.decisions.of(capability);
        if decision == Decision::Deny || !capability.scoped() || self.reaches(target) {
            return decision;
        }
        Decision::Deny
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_capability_is_named_as_serde_names_it() {
        for capability in Capability::ALL {
            let named = serde_json::to_value(capability).unwrap();
            assert_eq!(named.as_str(), Some(capability.as_str()));
        }
    }
}
