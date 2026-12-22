//! What a connection may do: the same vocabulary for every client on every transport. A device is
//! granted a decision per capability; the scoped ones count only inside its folders and harnesses.

use serde::{Deserialize, Serialize};

use crate::ids::{DeviceId, HarnessId};
use crate::wire::{Open, True, Variant, present};

mod ask;
mod decisions;
mod flavor;
mod scope;

pub use ask::{
    ASK_TIMEOUT_SECONDS, AccessAnswer, AccessAskParams, AccessAskResult, AccessChanged, AskTarget,
    AskedFor,
};
pub use decisions::Decisions;
pub use flavor::PathFlavor;

/// Everything a device may be granted, in the contract's order.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
pub enum Capability {
    /// See sessions: the list, their history, a turn as it streams. Scoped.
    #[serde(rename = "sessions.read")]
    SessionsRead,
    /// Write to an agent: prompts and their attachments. Scoped.
    #[serde(rename = "sessions.prompt")]
    SessionsPrompt,
    /// Answer an agent's permission requests and forms. Scoped.
    #[serde(rename = "sessions.approve")]
    SessionsApprove,
    /// Cancel a turn.
    #[serde(rename = "sessions.cancel")]
    SessionsCancel,
    /// Start or resume a session. Scoped.
    #[serde(rename = "sessions.start")]
    SessionsStart,
    /// Change a session's options: its model and its mode. Scoped.
    #[serde(rename = "sessions.configure")]
    SessionsConfigure,
    /// Close and delete sessions.
    #[serde(rename = "sessions.delete")]
    SessionsDelete,
    /// Look at folders on this machine (a folder picker). Scoped.
    #[serde(rename = "fs.browse")]
    FsBrowse,
    /// List and read files in a folder, and follow its changes. Scoped.
    #[serde(rename = "files.read")]
    FilesRead,
    /// Write files in a folder: make, rename, move and delete them. Scoped.
    #[serde(rename = "files.write")]
    FilesWrite,
    /// Change a folder's git repository. Scoped.
    #[serde(rename = "git.write")]
    GitWrite,
    /// See how much of each harness's subscription is used. Bounded by the device's harnesses.
    #[serde(rename = "usage.read")]
    UsageRead,
    /// Sign a harness in or out of its account.
    #[serde(rename = "agents.login")]
    AgentsLogin,
    /// Name a program for this machine to run (an MCP server, an agent added by its command), or
    /// an MCP server on its private network.
    #[serde(rename = "mcp.local")]
    McpLocal,
    /// Open the person's own shell in a terminal on this machine (`_ai.localix/terminals/open`
    /// with a `shell` source). No built-in grant allows it, the owner's included: a person
    /// grants it in `access.toml`. Scoped.
    #[serde(rename = "terminals.shell")]
    TerminalsShell,
    /// Let an agent's tool call use an approved app of this machine's own session
    /// (`_ai.localix/computer/*`). No built-in grant allows it, the owner's and an unlisted
    /// `local`'s included: a person grants it in `access.toml`, and the machine's owner must
    /// still turn it on there (LXD-043).
    #[serde(rename = "computer.use")]
    ComputerUse,
    /// The same while the machine stays locked (the locked mode), beside `computer.use`. No
    /// built-in grant allows it either.
    #[serde(rename = "computer.locked")]
    ComputerLocked,
    /// Update the daemon and the harnesses.
    #[serde(rename = "daemon.update")]
    DaemonUpdate,
    /// Pair, revoke and change devices, answer their asks, read the access log.
    #[serde(rename = "devices.manage")]
    DevicesManage,
    /// Sign this machine in to the person's Localix Account, end an attempt, sign it out
    /// (`_ai.localix/auth/*`); reading where the sign-in stands needs nothing.
    #[serde(rename = "account.manage")]
    AccountManage,
}

impl Variant for Capability {}

impl Capability {
    /// Every capability, in the contract's order.
    pub const ALL: [Self; 20] = [
        Self::SessionsRead,
        Self::SessionsPrompt,
        Self::SessionsApprove,
        Self::SessionsCancel,
        Self::SessionsStart,
        Self::SessionsConfigure,
        Self::SessionsDelete,
        Self::FsBrowse,
        Self::FilesRead,
        Self::FilesWrite,
        Self::GitWrite,
        Self::UsageRead,
        Self::AgentsLogin,
        Self::McpLocal,
        Self::TerminalsShell,
        Self::ComputerUse,
        Self::ComputerLocked,
        Self::DaemonUpdate,
        Self::DevicesManage,
        Self::AccountManage,
    ];

    /// The capabilities a daemon of the same protocol may not name yet (they came after it): a
    /// grant that leaves one out reads it as `Deny`.
    pub const LATER: [Self; 2] = [Self::ComputerUse, Self::ComputerLocked];

    /// Whether it counts only inside the device's folders and harnesses (`SCOPED`).
    #[must_use]
    pub const fn scoped(self) -> bool {
        match self {
            Self::SessionsRead
            | Self::SessionsPrompt
            | Self::SessionsApprove
            | Self::SessionsStart
            | Self::SessionsConfigure
            | Self::FsBrowse
            | Self::FilesRead
            | Self::FilesWrite
            | Self::GitWrite
            | Self::TerminalsShell => true,
            Self::SessionsCancel
            | Self::SessionsDelete
            | Self::UsageRead
            | Self::AgentsLogin
            | Self::McpLocal
            | Self::ComputerUse
            | Self::ComputerLocked
            | Self::DaemonUpdate
            | Self::DevicesManage
            | Self::AccountManage => false,
        }
    }

    pub(crate) const fn index(self) -> usize {
        self as usize
    }
}

/// What a device was granted for one capability.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Decision {
    /// It may.
    Allow,
    /// A device that manages devices is asked each time (`_ai.localix/access/ask`).
    Ask,
    /// It may not.
    Deny,
}

impl Variant for Decision {}

/// What a connection's device was granted, as `initialize` says it in `ai.localix/daemon`: a
/// client hides what it may not do. Absent `folders` or `harnesses` means every one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct DeviceGrant {
    /// The device.
    pub device: DeviceId,
    /// What the person calls it.
    pub name: String,
    /// One per capability.
    pub decisions: Decisions,
    /// The folders the scoped capabilities count in.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub folders: Option<Vec<String>>,
    /// The harnesses the scoped capabilities count in.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub harnesses: Option<Vec<HarnessId>>,
    /// The device has no role on this machine yet (a device of the account's trust log the
    /// machine gave none): every decision is `deny`, and a call that needs a capability is
    /// refused `no-role`, so a client says it is not allowed here yet rather than not granted.
    #[serde(
        rename = "noRole",
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub no_role: Option<True>,
    /// How the machine that made the grant writes its folders: the edge says it (R6); a grant
    /// read from the wire is a client's view and decides nothing.
    #[serde(skip)]
    pub paths: PathFlavor,
}

impl DeviceGrant {
    /// The grant of the person at this machine (`local`) when `access.toml` says nothing of
    /// them: everything, a shell in a terminal too, but using the computer, which only a grant
    /// names. `local` is the daemon's 0600 socket, which only the person's own programs reach
    /// (S4), and those already run as them; a program there is not the person at the machine.
    #[must_use]
    pub fn local() -> Self {
        Self {
            decisions: Decisions::all(Decision::Allow)
                .with(Capability::ComputerUse, Decision::Deny)
                .with(Capability::ComputerLocked, Decision::Deny),
            ..Self::owner()
        }
    }

    /// The grant of this machine's browser (`browser`) when `access.toml` says nothing of it:
    /// chats and their files inside `folder` alone, where each chat gets a folder of its own. It
    /// starts, reads, writes to, configures and deletes those chats and makes their folders; it
    /// never browses the machine, changes git, opens a shell, signs an agent in, names a local
    /// MCP server, updates the daemon or manages devices. What a page shows the agent is written
    /// by whoever made the page, so the agent it talks to is kept to that folder.
    #[must_use]
    pub fn browser(folder: String) -> Self {
        let allowed = [
            Capability::SessionsRead,
            Capability::SessionsPrompt,
            Capability::SessionsApprove,
            Capability::SessionsCancel,
            Capability::SessionsStart,
            Capability::SessionsConfigure,
            Capability::SessionsDelete,
            Capability::FilesRead,
            Capability::FilesWrite,
            Capability::UsageRead,
        ];
        let decisions = (allowed.into_iter())
            .fold(Decisions::all(Decision::Deny), |decisions, capability| {
                decisions.with(capability, Decision::Allow)
            });
        Self {
            device: DeviceId::browser(),
            name: "This machine's browser".to_owned(),
            decisions,
            folders: Some(vec![folder]),
            harnesses: None,
            no_role: None,
            paths: PathFlavor::default(),
        }
    }

    /// The built-in `owner` profile as a grant of this machine: everything but a shell in a
    /// terminal, which a grant names (S1) for any device but an unlisted `local`.
    #[must_use]
    pub fn owner() -> Self {
        Self {
            device: DeviceId::local(),
            name: "This machine".to_owned(),
            decisions: Decisions::all(Decision::Allow)
                .with(Capability::TerminalsShell, Decision::Deny)
                .with(Capability::ComputerUse, Decision::Deny)
                .with(Capability::ComputerLocked, Decision::Deny),
            folders: None,
            harnesses: None,
            no_role: None,
            paths: PathFlavor::Posix,
        }
    }

    /// The grant of a device of the account's trust log this machine gave no role: it connects,
    /// and may do nothing that needs a capability (every one `deny`, a call refused `no-role`).
    #[must_use]
    pub fn no_role(device: DeviceId, name: String) -> Self {
        Self {
            device,
            name,
            decisions: Decisions::all(Decision::Deny),
            folders: None,
            harnesses: None,
            no_role: Some(True),
            paths: PathFlavor::default(),
        }
    }

    /// Whether the device has no role on this machine yet.
    #[must_use]
    pub const fn has_no_role(&self) -> bool {
        self.no_role.is_some()
    }
}

/// The code a call is refused with for want of a capability; its `data` is an [`AccessRefusal`].
pub const ACCESS_REFUSED: i32 = -32003;

/// Why a call was refused for want of access.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum RefusalReason {
    /// The device's grant does not allow it.
    NotGranted,
    /// The device was asked about and a manager said no.
    Denied,
    /// Nobody answered the ask in time.
    Timeout,
    /// The grant says ask, and no device that manages devices is connected.
    NobodyToAsk,
    /// The device was revoked while the call waited.
    Revoked,
    /// The device has no role on this machine yet: a manager gives it one.
    NoRole,
    /// Only a client on the computer itself may do it (the socket's or the embedded bridge's
    /// `local`), whatever a device's grant: turning remote access off from a device that came
    /// through the relay would end its own way in.
    NotHere,
}

impl Variant for RefusalReason {}

/// The `data` of an [`ACCESS_REFUSED`] error.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct AccessRefusal {
    /// The capability the call needed.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub capability: Option<Open<Capability>>,
    /// Why it was refused.
    pub reason: Open<RefusalReason>,
}

crate::wire::objects!(DeviceGrant, AccessRefusal,);
