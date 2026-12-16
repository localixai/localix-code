//! A device of the account's trust log revoked on this machine stays revoked: its line in
//! `access.toml` says `profile = "revoked"`, so it gets no grant (S1) and its key is refused,
//! until the machine's owner allows it again with `devices set --profile` or `devices allow`.

use std::path::Path;

use localixd_contracts::access::{Capability, Decision};
use localixd_contracts::ids::DeviceId;
use tempfile::TempDir;

use super::{ACCESS_FILE, KEY, env, read};
use crate::devices::{
    DevicesError, KeyRefusal, base64url, device_lines, list_devices, read_view, revoke_device,
    rule_device, set_device,
};
use crate::devices_command::{Changes, RuleList};

pub(super) const MAC: &str = "4c769ca19f77fc7b0d96762d31be401f";

/// A home whose trust log holds one device of the account, `MAC`, by the Noise key `KEY`, and
/// whose `access.toml` gives the account's devices `owner` unless they are listed.
pub(super) fn account_home() -> (TempDir, DeviceId) {
    let (home, mac) = bare_account_home();
    let defaults = "[defaults]\naccount_profile = \"owner\"\n";
    std::fs::write(home.path().join(ACCESS_FILE), defaults).unwrap();
    (home, mac)
}

/// A home whose trust log holds one device of the account, `MAC`, by the Noise key `KEY`.
pub(super) fn bare_account_home() -> (TempDir, DeviceId) {
    let home = TempDir::new().unwrap();
    let trust = home.path().join(crate::trust::TRUST_FOLDER);
    std::fs::create_dir_all(&trust).unwrap();
    let log = serde_json::json!({
        "account": "person-1",
        "entries": [],
        "devices": [{ "device": MAC, "noise": base64url(&KEY), "name": "Chrome on Mac" }],
    });
    std::fs::write(trust.join(crate::trust::LOG_FILE), log.to_string()).unwrap();
    (home, DeviceId::try_from(MAC.to_owned()).unwrap())
}

/// What the device may do on the machine now, as a new connection's handshake reads it.
pub(super) fn granted(home: &Path, capability: Capability) -> Option<Decision> {
    let view = read_view(home, &env()).unwrap();
    let grant = view.device_of(&KEY).ok()?;
    Some(grant.decisions.of(capability))
}

/// "revoking a device of the account that the file lists keeps it out: it does not fall back to
/// what the account's devices get unlisted"
#[test]
fn a_listed_device_of_the_account_revoked_gets_nothing() {
    let (home, mac) = account_home();
    let listed = format!("[devices.{MAC}]\nname = \"Chrome on Mac\"\nprofile = \"owner\"\n");
    std::fs::write(home.path().join(ACCESS_FILE), listed).unwrap();
    assert_eq!(
        granted(home.path(), Capability::FilesWrite),
        Some(Decision::Allow)
    );
    assert_eq!(revoke_device(home.path(), &mac).unwrap(), 0);
    let view = read_view(home.path(), &env()).unwrap();
    assert!(view.grants.iter().all(|grant| grant.device != mac));
    assert_eq!(view.device_of(&KEY).unwrap_err(), KeyRefusal::Revoked);
    assert!(view.admitted(&mac).is_none());
    let access = read(home.path(), ACCESS_FILE);
    assert!(access.contains("profile = \"revoked\""), "{access}");
}

/// "a device of the account the file does not list can be revoked too, and the list shows it
/// revoked"
#[test]
fn an_unlisted_device_of_the_account_revoked_is_listed_revoked() {
    let (home, mac) = account_home();
    assert_eq!(
        granted(home.path(), Capability::SessionsPrompt),
        Some(Decision::Allow)
    );
    revoke_device(home.path(), &mac).unwrap();
    assert_eq!(granted(home.path(), Capability::SessionsPrompt), None);
    let lines = device_lines(home.path()).unwrap();
    let line = lines.iter().find(|line| line.id == mac).unwrap();
    assert_eq!(
        (line.name.as_str(), line.profile.as_deref().unwrap_or("")),
        ("Chrome on Mac", "revoked")
    );
    let list = list_devices(home.path()).unwrap();
    let row = list.devices.iter().find(|row| row.id == mac).unwrap();
    let profile = row
        .profile
        .as_ref()
        .map(localixd_contracts::wire::NonEmpty::as_str);
    assert_eq!(profile, Some("revoked"));
    let offered: Vec<&str> = (list.profiles.iter())
        .map(localixd_contracts::wire::NonEmpty::as_str)
        .collect();
    assert!(!offered.contains(&"revoked"), "{offered:?}");
}

/// "narrowing a revoked device keeps it revoked; allowing it gives it the account's devices'
/// grant again, with what was narrowed kept"
#[test]
fn allow_lifts_a_revoke_and_deny_does_not() {
    let (home, mac) = account_home();
    revoke_device(home.path(), &mac).unwrap();
    let write = ["files.write".to_owned()];
    rule_device(home.path(), MAC, RuleList::Deny, &write).unwrap();
    assert_eq!(granted(home.path(), Capability::FilesRead), None);
    let shell = ["terminals.shell".to_owned()];
    rule_device(home.path(), MAC, RuleList::Allow, &shell).unwrap();
    assert_eq!(
        granted(home.path(), Capability::TerminalsShell),
        Some(Decision::Allow)
    );
    assert_eq!(
        granted(home.path(), Capability::FilesWrite),
        Some(Decision::Deny)
    );
    assert_eq!(
        granted(home.path(), Capability::SessionsPrompt),
        Some(Decision::Allow)
    );
}

/// "a profile set lifts a revoke; a name set does not; revoked is not a profile to set"
#[test]
fn set_with_a_profile_lifts_a_revoke() {
    let (home, mac) = account_home();
    revoke_device(home.path(), &mac).unwrap();
    let named = Changes {
        name: Some("Old Mac".to_owned()),
        ..Changes::default()
    };
    set_device(home.path(), MAC, &named).unwrap();
    assert_eq!(granted(home.path(), Capability::SessionsRead), None);
    let revoked = Changes {
        profile: Some("revoked".to_owned()),
        ..Changes::default()
    };
    let refused = set_device(home.path(), MAC, &revoked).unwrap_err();
    assert!(matches!(refused, DevicesError::Refused(_)), "{refused}");
    let chat = Changes {
        profile: Some("chat".to_owned()),
        ..Changes::default()
    };
    set_device(home.path(), MAC, &chat).unwrap();
    assert_eq!(
        granted(home.path(), Capability::SessionsPrompt),
        Some(Decision::Allow)
    );
    assert_eq!(
        granted(home.path(), Capability::DevicesManage),
        Some(Decision::Deny)
    );
    assert_eq!(
        granted(home.path(), Capability::TerminalsShell),
        Some(Decision::Ask),
        "still asked, as for a device of the account"
    );
}

/// "a revoked device that is not the account's has no default to start from: allow says how to
/// give it a profile"
#[test]
fn allow_on_a_revoked_device_outside_the_account_is_refused() {
    let home = TempDir::new().unwrap();
    let text = "[devices.phone]\nprofile = \"revoked\"\n";
    std::fs::write(home.path().join(ACCESS_FILE), text).unwrap();
    let read_only = ["sessions.read".to_owned()];
    let refused = rule_device(home.path(), "phone", RuleList::Allow, &read_only).unwrap_err();
    assert!(refused.to_string().contains("--profile"), "{refused}");
    assert_eq!(read(home.path(), ACCESS_FILE), text);
}

/// "an ask answered always after its device was revoked does not let it in again: only the
/// owner's own allow does"
#[test]
fn an_always_answered_after_a_revoke_keeps_the_device_revoked() {
    let (home, mac) = account_home();
    revoke_device(home.path(), &mac).unwrap();
    let shell = ["terminals.shell".to_owned()];
    crate::devices::allow_asked(home.path(), MAC, &shell).unwrap();
    assert_eq!(granted(home.path(), Capability::TerminalsShell), None);
    assert!(read(home.path(), ACCESS_FILE).contains("profile = \"revoked\""));
}
