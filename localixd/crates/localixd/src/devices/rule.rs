//! A device's allow, ask and deny lists changed: the capabilities named put on one list and taken
//! off the other two, over its profile.

use std::path::Path;

use localixd_config::access::Device;
use localixd_contracts::access::{Capability, Decision};

use super::edit::change_device;
use super::lift::OnRevoked;
use super::lock::Changing;
use super::{DevicesError, refused};

/// `devices allow|ask|deny`: the capabilities put on one of the device's lists and taken off
/// the other two. `allow` is the owner letting a revoked device of the account in again; `ask`
/// and `deny` keep it revoked.
///
/// # Errors
/// [`DevicesError::Refused`] for a device neither listed nor `local`; the files' errors.
pub fn rule_device(
    home: &Path,
    id: &str,
    list: Decision,
    capabilities: &[Capability],
) -> Result<(), DevicesError> {
    let on_revoked = match list {
        Decision::Allow => OnRevoked::Lifted,
        Decision::Ask | Decision::Deny => OnRevoked::Stays,
    };
    rule(&Changing::begin(home)?, id, list, capabilities, on_revoked)
}

/// An ask answered "always" (`_ai.localix/devices/allow` through the keeper): the capabilities
/// put on the device's `allow`. A device revoked while its ask waited stays revoked: only the
/// owner's own `devices allow` or `devices set --profile` lets it in again (S1).
///
/// # Errors
/// As [`rule_device`].
pub fn allow_asked(home: &Path, id: &str, capabilities: &[Capability]) -> Result<(), DevicesError> {
    let files = Changing::begin(home)?;
    rule(&files, id, Decision::Allow, capabilities, OnRevoked::Stays)
}

/// The capabilities put on the device's `list` and taken off the other two, in a change under way.
pub(super) fn rule(
    files: &Changing<'_>,
    id: &str,
    list: Decision,
    capabilities: &[Capability],
    on_revoked: OnRevoked,
) -> Result<(), DevicesError> {
    change_device(files, id, on_revoked, |entry| {
        put(entry, list, capabilities);
        Ok(())
    })
}

/// `capabilities` put on the entry's `list` and taken off the other two.
pub(super) fn put(entry: &mut Device, list: Decision, capabilities: &[Capability]) {
    for (each, held) in [
        (Decision::Allow, &mut entry.allow),
        (Decision::Ask, &mut entry.ask),
        (Decision::Deny, &mut entry.deny),
    ] {
        let mut next: Vec<Capability> = (held.take().unwrap_or_default().into_iter())
            .filter(|capability| !capabilities.contains(capability))
            .collect();
        if each == list {
            for capability in capabilities {
                if !next.contains(capability) {
                    next.push(*capability);
                }
            }
        }
        *held = (!next.is_empty()).then_some(next);
    }
}

/// A capability's name on the wire (`files.read`).
#[must_use]
pub fn capability_name(capability: Capability) -> String {
    serde_json::to_value(capability)
        .ok()
        .and_then(|value| value.as_str().map(str::to_owned))
        .unwrap_or_default()
}

/// The capabilities a command's words name.
///
/// # Errors
/// [`DevicesError::Refused`] for a word no capability is, naming every one.
pub(crate) fn capabilities_of(words: &[String]) -> Result<Vec<Capability>, DevicesError> {
    let parsed: Vec<Option<Capability>> = words
        .iter()
        .map(|word| serde_json::from_value(serde_json::Value::String(word.clone())).ok())
        .collect();
    let unknown: Vec<&str> = words
        .iter()
        .zip(&parsed)
        .filter(|(_, capability)| capability.is_none())
        .map(|(word, _)| word.as_str())
        .collect();
    if unknown.is_empty() {
        return Ok(parsed.into_iter().flatten().collect());
    }
    let every: Vec<String> = Capability::ALL.into_iter().map(capability_name).collect();
    Err(refused(format!(
        "unknown capability {}; one of {}",
        unknown.join(", "),
        every.join(", ")
    )))
}
