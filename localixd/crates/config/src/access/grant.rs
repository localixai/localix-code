//! What a device may do, computed from `access.toml`: its profile's rules, then its own, deny over
//! ask over allow, anything not allowed refused; its folders and harnesses only narrow its
//! profile's. Pure: a folder's real path is what the caller's `real` says, read once with the file
//! (the shell's `canonicalize`), so no call checked against a grant reads the disk.

use localixd_contracts::access::Capability::{
    self, AccountManage, DevicesManage, FilesRead, SessionsApprove, SessionsCancel, SessionsPrompt,
    SessionsRead, SessionsStart, TerminalsShell, UsageRead,
};
use localixd_contracts::access::{
    ASK_TIMEOUT_SECONDS, Decision, Decisions, DeviceGrant, PathFlavor,
};
use localixd_contracts::ids::{DeviceId, HarnessId};
use localixd_contracts::time::Date;

use super::{AccessConfig, AccessProfile, Folder};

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

    /// Whether it allows `capability`. No profile allows `terminals.shell`: a person names it
    /// in a device's or a profile's `allow` (S1); only an unlisted `local` has it unnamed. The
    /// devices and the person's sign-in are the owner's alone to change.
    #[must_use]
    pub fn allows(self, capability: Capability) -> bool {
        match self {
            Self::Owner => capability != TerminalsShell,
            Self::Full => !matches!(capability, AccountManage | DevicesManage | TerminalsShell),
            Self::Chat => CHAT.contains(&capability),
            Self::Approver => APPROVER.contains(&capability),
            Self::Viewer => VIEWER.contains(&capability),
        }
    }
}

/// One set of rules as the grant reads them: a profile's or a device's.
struct Rules<'a> {
    base: Option<BuiltIn>,
    allow: &'a [Capability],
    ask: &'a [Capability],
    deny: &'a [Capability],
    folders: Option<&'a [Folder]>,
    harnesses: Option<&'a [HarnessId]>,
}

/// Which of a set of rules' lists.
#[derive(Debug, Clone, Copy)]
enum List {
    Allow,
    Ask,
    Deny,
}

impl Rules<'_> {
    fn says(&self, list: List, capability: Capability) -> bool {
        let named = match list {
            List::Allow => self.allow,
            List::Ask => self.ask,
            List::Deny => self.deny,
        };
        named.contains(&capability)
    }
}

/// `folder` as `access.toml` means it: `~` and `~/…` (on Windows `~\…` too) under the person's
/// `home`, then walked (`.` and `..`) as `paths` writes it; a relative folder stays as written,
/// which holds no absolute path.
#[must_use]
pub fn absolute_folder(folder: &str, home: &str, paths: PathFlavor) -> String {
    let under = |rest: &str| {
        rest.starts_with('/') || (paths == PathFlavor::Windows && rest.starts_with('\\'))
    };
    let expanded = match folder.strip_prefix('~') {
        Some("") => home.to_owned(),
        Some(rest) if under(rest) => format!("{home}{rest}"),
        _ => folder.to_owned(),
    };
    paths.normal(&expanded).unwrap_or(expanded)
}

/// How the edge reads a folder of the file: its real path (`absolute_folder`, then the
/// system's), written as `paths` writes paths.
#[derive(Clone, Copy)]
pub struct Reals<'edge> {
    /// How this machine writes a path.
    pub paths: PathFlavor,
    /// A folder's real path.
    pub real: &'edge dyn Fn(&str) -> String,
}

impl std::fmt::Debug for Reals<'_> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Reals")
            .field("paths", &self.paths)
            .finish_non_exhaustive()
    }
}

impl AccessConfig {
    /// A profile's rules: a built-in one, or the person's, which may start from a built-in one;
    /// none for a name neither knows, or one that extends a profile that is not built in.
    fn profile_rules(&self, name: &AccessProfile) -> Option<Rules<'_>> {
        if let Some(own) = self.profiles.get(name) {
            let base = match &own.extends {
                Some(base) => Some(BuiltIn::named(base.as_str())?),
                None => None,
            };
            return Some(Rules {
                base,
                allow: own.allow.as_deref().unwrap_or_default(),
                ask: own.ask.as_deref().unwrap_or_default(),
                deny: own.deny.as_deref().unwrap_or_default(),
                folders: own.folders.as_deref(),
                harnesses: own.harnesses.as_deref(),
            });
        }
        Some(Rules {
            base: Some(BuiltIn::named(name.as_str())?),
            allow: &[],
            ask: &[],
            deny: &[],
            folders: None,
            harnesses: None,
        })
    }

    /// What `device` may do now. None for a device not listed, expired before `today`, or naming
    /// a profile nobody knows: such a credential gets nothing. `reals` gives a folder's real
    /// path.
    #[must_use]
    pub fn grant_for(
        &self,
        device: &DeviceId,
        today: &Date,
        reals: Reals<'_>,
    ) -> Option<DeviceGrant> {
        let entry = self.devices.get(device)?;
        if entry
            .expires
            .as_ref()
            .is_some_and(|expires| expires.as_str() < today.as_str())
        {
            return None;
        }
        let profile = self.profile_rules(&entry.profile)?;
        let own = Rules {
            base: None,
            allow: entry.allow.as_deref().unwrap_or_default(),
            ask: entry.ask.as_deref().unwrap_or_default(),
            deny: entry.deny.as_deref().unwrap_or_default(),
            folders: entry.folders.as_deref(),
            harnesses: entry.harnesses.as_deref(),
        };
        let has = |list, capability| profile.says(list, capability) || own.says(list, capability);
        let mut decisions = Decisions::all(Decision::Deny);
        for capability in Capability::ALL {
            let allowed = profile.base.is_some_and(|base| base.allows(capability))
                || has(List::Allow, capability);
            let decision = if has(List::Deny, capability) {
                Decision::Deny
            } else if has(List::Ask, capability) {
                Decision::Ask
            } else if allowed {
                Decision::Allow
            } else {
                Decision::Deny
            };
            decisions = decisions.with(capability, decision);
        }
        let real = |folders: Option<&[Folder]>| {
            folders.map(|list| {
                list.iter()
                    .map(|folder| (reals.real)(folder.as_str()))
                    .collect()
            })
        };
        Some(DeviceGrant {
            device: device.clone(),
            name: entry
                .name
                .as_ref()
                .map_or_else(|| device.to_string(), |name| name.as_str().to_owned()),
            decisions,
            folders: narrow_folders(reals.paths, real(profile.folders), real(own.folders)),
            harnesses: narrow_harnesses(profile.harnesses, own.harnesses),
            paths: reals.paths,
        })
    }

    /// The grant of the person at this machine (`local`): everything while `access.toml` does
    /// not list it (`DeviceGrant::local`), else what it says, which may be nothing.
    #[must_use]
    pub fn local_grant(&self, today: &Date, reals: Reals<'_>) -> Option<DeviceGrant> {
        let local = DeviceId::local();
        if self.devices.contains_key(&local) {
            return self.grant_for(&local, today, reals);
        }
        Some(DeviceGrant {
            paths: reals.paths,
            ..DeviceGrant::local()
        })
    }

    /// The grant of this machine's browser (`browser`): chats inside `chats` alone while
    /// `access.toml` does not list it (`DeviceGrant::browser`), else what it says.
    #[must_use]
    pub fn browser_grant(
        &self,
        today: &Date,
        reals: Reals<'_>,
        chats: &str,
    ) -> Option<DeviceGrant> {
        let browser = DeviceId::browser();
        if self.devices.contains_key(&browser) {
            return self.grant_for(&browser, today, reals);
        }
        Some(DeviceGrant {
            paths: reals.paths,
            ..DeviceGrant::browser((reals.real)(chats))
        })
    }

    /// Every folder the file names, each once: what the shell reads to its real path.
    #[must_use]
    pub fn folders(&self) -> Vec<&str> {
        let mut out: Vec<&str> = Vec::new();
        let profiles = self
            .profiles
            .values()
            .map(|profile| profile.folders.as_deref());
        let devices = self
            .devices
            .values()
            .map(|device| device.folders.as_deref());
        for folder in profiles.chain(devices).flatten().flatten() {
            if !out.contains(&folder.as_str()) {
                out.push(folder.as_str());
            }
        }
        out
    }

    /// How long an asked call waits for a manager, in seconds.
    #[must_use]
    pub fn ask_timeout_seconds(&self) -> u16 {
        self.defaults
            .as_ref()
            .and_then(|defaults| defaults.ask_timeout_seconds)
            .map_or(ASK_TIMEOUT_SECONDS, super::AskTimeout::seconds)
    }
}

/// The narrower of two folder scopes: a device's folders count only inside its profile's.
fn narrow_folders(
    paths: PathFlavor,
    profile: Option<Vec<String>>,
    device: Option<Vec<String>>,
) -> Option<Vec<String>> {
    match (profile, device) {
        (outer, None) => outer,
        (None, inner) => inner,
        (Some(outer), Some(inner)) => Some(
            inner
                .into_iter()
                .filter(|folder| outer.iter().any(|each| paths.within(folder, each)))
                .collect(),
        ),
    }
}

fn narrow_harnesses(
    profile: Option<&[HarnessId]>,
    device: Option<&[HarnessId]>,
) -> Option<Vec<HarnessId>> {
    match (profile, device) {
        (outer, None) => outer.map(<[HarnessId]>::to_vec),
        (None, Some(inner)) => Some(inner.to_vec()),
        (Some(outer), Some(inner)) => Some(
            inner
                .iter()
                .filter(|id| outer.contains(id))
                .cloned()
                .collect(),
        ),
    }
}
