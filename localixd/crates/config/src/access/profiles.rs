//! The profiles every daemon knows by name (`owner`, `full`, `work`, `chat`, `approver`,
//! `viewer`) and the capabilities each allows: the base a profile or a device of `access.toml`
//! builds on, and what `[defaults] account_profile` may give every device of the account's trust
//! log the file does not list.

use localixd_contracts::access::Capability::{
    self, AccountManage, ComputerLocked, ComputerUse, DevicesManage, FilesRead, FilesWrite,
    FsBrowse, GitWrite, SessionsApprove, SessionsCancel, SessionsConfigure, SessionsPrompt,
    SessionsRead, SessionsStart, TerminalsShell, UsageRead,
};

/// The profiles every daemon knows, by name, and what each allows.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BuiltIn {
    /// Everything but a shell in a terminal: the person at this machine.
    Owner,
    /// Everything but managing devices and a shell in a terminal.
    Full,
    /// A day's work in the device's folders and harnesses: sessions, files, git and usage; no
    /// administration, no agent's sign-in, no local program, no shell, no computer.
    Work,
    /// Day-to-day work in the device's folders and harnesses.
    Chat,
    /// A phone that gets notifications: read, answer, cancel.
    Approver,
    /// Looking only.
    Viewer,
}

const CHAT: &[Capability] = &[
    SessionsRead,
    SessionsPrompt,
    SessionsApprove,
    SessionsCancel,
    SessionsStart,
    FilesRead,
    UsageRead,
];
const WORK: &[Capability] = &[
    SessionsRead,
    SessionsPrompt,
    SessionsApprove,
    SessionsCancel,
    SessionsStart,
    SessionsConfigure,
    FsBrowse,
    FilesRead,
    FilesWrite,
    GitWrite,
    UsageRead,
];
const APPROVER: &[Capability] = &[SessionsRead, SessionsApprove, SessionsCancel];
const VIEWER: &[Capability] = &[SessionsRead, FilesRead, UsageRead];

impl BuiltIn {
    /// Every built-in profile.
    pub const ALL: [Self; 6] = [
        Self::Owner,
        Self::Full,
        Self::Work,
        Self::Chat,
        Self::Approver,
        Self::Viewer,
    ];

    /// The built-in profile of that name.
    #[must_use]
    pub fn named(name: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|each| each.name() == name)
    }

    /// Its name in `access.toml`.
    #[must_use]
    pub const fn name(self) -> &'static str {
        match self {
            Self::Owner => "owner",
            Self::Full => "full",
            Self::Work => "work",
            Self::Chat => "chat",
            Self::Approver => "approver",
            Self::Viewer => "viewer",
        }
    }

    /// Whether it allows `capability`. No profile allows `terminals.shell`, `computer.use` or
    /// `computer.locked`: a person names it
    /// in a device's or a profile's `allow` (S1); only an unlisted `local` has it unnamed. The
    /// devices and the person's sign-in are the owner's alone to change.
    #[must_use]
    pub fn allows(self, capability: Capability) -> bool {
        match self {
            Self::Owner => !matches!(capability, TerminalsShell | ComputerUse | ComputerLocked),
            Self::Full => !matches!(
                capability,
                AccountManage | DevicesManage | TerminalsShell | ComputerUse | ComputerLocked
            ),
            Self::Work => WORK.contains(&capability),
            Self::Chat => CHAT.contains(&capability),
            Self::Approver => APPROVER.contains(&capability),
            Self::Viewer => VIEWER.contains(&capability),
        }
    }
}
