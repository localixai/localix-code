//! The profiles every daemon knows by name (`owner`, `full`, `chat`, `approver`, `viewer`) and
//! the capabilities each allows: the base a profile or a device of `access.toml` builds on, and
//! what a device of the account's trust log gets when the file does not list it.

use localixd_contracts::access::Capability::{
    self, AccountManage, ComputerLocked, ComputerUse, DevicesManage, FilesRead, SessionsApprove,
    SessionsCancel, SessionsPrompt, SessionsRead, SessionsStart, TerminalsShell, UsageRead,
};

/// The profiles every daemon knows, by name, and what each allows.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BuiltIn {
    /// Everything but a shell in a terminal: the person at this machine.
    Owner,
    /// Everything but managing devices and a shell in a terminal.
    Full,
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
const APPROVER: &[Capability] = &[SessionsRead, SessionsApprove, SessionsCancel];
const VIEWER: &[Capability] = &[SessionsRead, FilesRead, UsageRead];

impl BuiltIn {
    /// Every built-in profile.
    pub const ALL: [Self; 5] = [
        Self::Owner,
        Self::Full,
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
            Self::Chat => CHAT.contains(&capability),
            Self::Approver => APPROVER.contains(&capability),
            Self::Viewer => VIEWER.contains(&capability),
        }
    }
}
