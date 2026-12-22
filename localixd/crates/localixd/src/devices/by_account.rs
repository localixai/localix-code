//! A device a machine that admits by account lets in (`docs/trust.md`, "By account"): the relay
//! vouched that its token is of this machine's account, and its static key proved itself in the
//! handshake, so it is made a device of its own, `acct-<hex of its key's hash>`, its key kept in
//! `devices.json` like a paired browser's. Its role is what `devices approve` gave a device of the
//! account (owner, a terminal named on its line: TERM-149), or `[defaults] account_profile` when
//! the person named one; a line written for it narrows it as for any device, and a revoke keeps
//! it out (its key stays under a revoked entry, `change.rs`).

use std::path::Path;

use localixd_contracts::access::{Capability, Decision};
use localixd_contracts::ids::DeviceId;

use super::change::add_key_at;
use super::lift::OnRevoked;
use super::lock::Changing;
use super::rule::rule;
use super::{DevicesError, now, read_access};

/// The name such a device is listed by until the person renames it.
pub(super) const NAME: &str = "Device of the account";

/// The id prefix of such a device.
const PREFIX: &str = "acct-";

/// The role such a device gets when `[defaults] account_profile` names none.
const ROLE: &str = "owner";

/// The id of the key whose hash is `hash`, its first `length` characters.
fn account_device_id(hash: &str, length: usize) -> String {
    let prefix: String = hash.chars().take(length).collect();
    format!("{PREFIX}{prefix}")
}

/// Whether `id` is a device a machine let in by account.
pub(crate) fn is_by_account(id: &DeviceId) -> bool {
    id.as_str().starts_with(PREFIX)
}

/// What `localixd devices revoke` says of `id` revoked, with how many tokens or keys. A revoke
/// refuses the key of a device of the account, not the account: signed in there still, the device
/// may come back with a new key, so the words name what keeps it out.
pub(crate) fn revoked_words(id: &DeviceId, tokens: usize) -> String {
    let plural = if tokens == 1 { "" } else { "s" };
    let mut said = format!("revoked {id} ({tokens} token{plural})");
    if is_by_account(id) {
        said.push_str(
            "\nit is a device of your account: while it is signed in there it can come back with a \
             new key;\nto keep it out, sign it out of your Localix Account as well",
        );
    }
    said
}

/// Makes the key `public_key` a device let in by account, or finds the one it is already.
///
/// # Errors
/// The files' errors, and a default role `access.toml` cannot grant.
pub fn admit_by_account(home: &Path, public_key: &[u8; 32]) -> Result<DeviceId, DevicesError> {
    let created = now()?;
    let files = Changing::begin(home)?;
    let (_, config) = read_access(home)?;
    let chosen = (config.defaults.as_ref())
        .and_then(|defaults| defaults.account_profile.as_ref())
        .map(|profile| profile.as_str().to_owned());
    let held = super::read_devices(home)?;
    let hash = super::hex::key_hash(public_key);
    let new = !held.keys.keys().any(|at| at.as_str() == hash);
    let profile = chosen.as_deref().unwrap_or(ROLE);
    let id = add_key_at(
        &files,
        (public_key, NAME, profile),
        created,
        account_device_id,
    )?;
    if new && chosen.is_none() {
        // No built-in profile allows a shell (S1): it is named on the device's own line.
        let shell = [Capability::TerminalsShell];
        rule(
            &files,
            id.as_str(),
            Decision::Allow,
            &shell,
            OnRevoked::Lifted,
        )?;
    }
    Ok(id)
}
