//! A browser that paired under an invite made a device of the invite's profile. An invite is its
//! giver's word, and holds while the giver may give it: read as the browser pairs, in the change
//! that makes it a device, so a giver revoked or lowered out of managing devices since gives
//! nobody a way in (S1).

use std::collections::BTreeMap;
use std::path::Path;

use localixd_contracts::access::{Capability, Decision, DeviceGrant};
use localixd_contracts::ids::DeviceId;

use super::change::add_browser_at;
use super::lock::Changing;
use super::{now, read_view};
use crate::invites::HeldInvite;

/// Why a browser that proved its code is no device.
#[derive(Debug, thiserror::Error)]
pub enum NotEnrolled {
    /// The invite's giver is let in no more, or may not manage devices: there is no such invite.
    #[error("{0}, which gave the invite, manages no devices here any more")]
    Giver(DeviceId),
    /// The files did not take the browser, or did not read.
    #[error("{0}")]
    Failed(String),
}

fn failed(error: &impl std::fmt::Display) -> NotEnrolled {
    NotEnrolled::Failed(error.to_string())
}

/// Makes the browser `key`, called `name`, a device of `invite`'s profile; its grant (blocking).
///
/// # Errors
/// [`NotEnrolled::Giver`] once the giver may not give it, writing nothing;
/// [`NotEnrolled::Failed`] when the files do not take the browser.
pub fn enrol(
    (home, env): (&Path, &BTreeMap<String, String>),
    (key, name): (&[u8; 32], &str),
    invite: &HeldInvite,
) -> Result<DeviceGrant, NotEnrolled> {
    let files = Changing::begin(home).map_err(|error| failed(&error))?;
    let view = read_view(home, env).map_err(|error| failed(&error))?;
    // One asked each time (`ask`) may have been let through by another manager's yes.
    let gives = (view.admitted(&invite.by))
        .is_some_and(|grant| grant.decisions.of(Capability::DevicesManage) != Decision::Deny);
    if !gives {
        return Err(NotEnrolled::Giver(invite.by.clone()));
    }
    let created = now().map_err(|error| failed(&error))?;
    let device = add_browser_at(&files, key, name, &invite.profile, created)
        .map_err(|error| failed(&error))?;
    let view = read_view(home, env).map_err(|error| failed(&error))?;
    (view.grants.into_iter())
        .find(|grant| grant.device == device)
        .ok_or_else(|| failed(&format!("{device} is paired but has no grant")))
}
