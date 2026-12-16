//! What a device may do, computed from `access.toml`: its profile's rules, then its own, deny over
//! ask over allow, anything not allowed refused; its folders and harnesses only narrow its
//! profile's. Pure: a folder's real path is what the caller's `real` says, read once with the file
//! (the shell's `canonicalize`), so no call checked against a grant reads the disk.

use localixd_contracts::access::Capability;
use localixd_contracts::access::{
    ASK_TIMEOUT_SECONDS, Decision, Decisions, DeviceGrant, PathFlavor,
};
use localixd_contracts::ids::{DeviceId, HarnessId};
use localixd_contracts::time::Date;

use super::profiles::BuiltIn;
use super::{AccessConfig, AccessProfile, Device, DeviceName, Folder};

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
    /// none for a name neither knows, one that extends a profile that is not built in, or a
    /// revoked device's word, whatever profile of that name the file defines.
    fn profile_rules(&self, name: &AccessProfile) -> Option<Rules<'_>> {
        if name.is_revoked() {
            return None;
        }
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

    /// What `device` may do now. None for a device not listed, revoked, expired before `today`,
    /// or naming a profile nobody knows: such a credential gets nothing. `reals` gives a folder's
    /// real path.
    #[must_use]
    pub fn grant_for(
        &self,
        device: &DeviceId,
        today: &Date,
        reals: Reals<'_>,
    ) -> Option<DeviceGrant> {
        self.grant_of(device, self.devices.get(device)?, today, reals)
    }

    /// What `entry` lets `device` do now: none once it expired before `today` or for a profile
    /// nobody knows. The person's shell, in no built-in profile, is asked of a manager unless the
    /// profile's or the device's lines say allow or deny (A4).
    fn grant_of(
        &self,
        device: &DeviceId,
        entry: &Device,
        today: &Date,
        reals: Reals<'_>,
    ) -> Option<DeviceGrant> {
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
            let unsaid = !has(List::Allow, capability) && !has(List::Deny, capability);
            let decision = if has(List::Deny, capability) {
                Decision::Deny
            } else if has(List::Ask, capability)
                || (capability == Capability::TerminalsShell && unsaid)
            {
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
            no_role: None,
            paths: reals.paths,
        })
    }

    /// The grant of a device of the account's trust log, named `name` there: what the file says
    /// of it when it lists it (which may be nothing: a revoked one gets none), else the profile
    /// `[defaults] account_profile` names, else no role: it connects and may do nothing that
    /// needs a capability (`DeviceGrant::no_role`, `docs/trust.md`, "On each machine").
    #[must_use]
    pub fn account_grant(
        &self,
        device: &DeviceId,
        name: &str,
        today: &Date,
        reals: Reals<'_>,
    ) -> Option<DeviceGrant> {
        if self.devices.contains_key(device) {
            return self.grant_for(device, today, reals);
        }
        match self.account_entry(name) {
            Some(entry) => self.grant_of(device, &entry, today, reals),
            None => Some(DeviceGrant {
                paths: reals.paths,
                ..DeviceGrant::no_role(device.clone(), name.to_owned())
            }),
        }
    }

    /// What a device of the account's trust log, named `name` there, may do while the file does
    /// not list it: the profile `[defaults] account_profile` names, its shell asked; none when it
    /// names none, so such a device has no role here until the machine gives it one. A change
    /// to such a device (`devices allow`) starts from it, so listing it takes nothing away.
    #[must_use]
    pub fn account_entry(&self, name: &str) -> Option<Device> {
        let profile =
            (self.defaults.as_ref()).and_then(|defaults| defaults.account_profile.clone())?;
        Some(Device {
            name: DeviceName::try_from(name.to_owned()).ok(),
            profile,
            allow: None,
            ask: None,
            deny: None,
            folders: None,
            harnesses: None,
            expires: None,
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
