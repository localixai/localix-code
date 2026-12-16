//! A revoked device let in again (`profile = "revoked"`, `devices revoke`, S1): which changes do
//! it, and what its line starts from when one does.

use localixd_config::access::Device;

/// What a change does to a revoked device (`profile = "revoked"`, `devices revoke`): a profile
/// set (`devices set --profile`) or a capability allowed (`devices allow`) is its owner allowing
/// it again; a name, folders, an expiry, `ask` and `deny` only change what it will have then.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum OnRevoked {
    /// It stays revoked.
    Stays,
    /// It is given a profile again.
    Lifted,
}

/// A revoked entry given a profile again. A device of the account's trust log starts from what
/// it gets unlisted (`unlisted`: the account's devices' profile, a shell asked), its own name and
/// lines kept over it, so what was narrowed while it was revoked stays narrowed; any other keeps
/// the word until the change names a profile.
pub(super) fn lifted(entry: &Device, unlisted: Option<Device>) -> Device {
    let Some(base) = unlisted else {
        return entry.clone();
    };
    let ask = match (entry.ask.clone(), base.ask) {
        (Some(mut own), Some(asked)) => {
            for each in asked {
                if !own.contains(&each) {
                    own.push(each);
                }
            }
            Some(own)
        }
        (own, asked) => own.or(asked),
    };
    Device {
        name: entry.name.clone().or(base.name),
        profile: base.profile,
        allow: entry.allow.clone().or(base.allow),
        ask,
        deny: entry.deny.clone().or(base.deny),
        folders: entry.folders.clone().or(base.folders),
        harnesses: entry.harnesses.clone().or(base.harnesses),
        expires: entry.expires.clone().or(base.expires),
    }
}
