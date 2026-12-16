//! Roles on this machine (`docs/devices.md`, "Roles"): the account's devices listed with their
//! role or none, a role given over the protocol (`devices/set`, approval's `grant`) and the rules
//! that keep a manager, and the one migration that keeps what the account's devices had.

use localixd_contracts::access::{Capability, Decision};
use localixd_contracts::ext::roles::{DevicesSetParams, RoleGrant};
use localixd_contracts::ids::DeviceId;
use localixd_contracts::wire::Open;

use super::revoked::{MAC, account_home, bare_account_home, granted};
use super::{ACCESS_FILE, read};
use crate::devices::{DevicesError, grant_joined, list_devices, migrate_roles, set_role};

fn set(json: serde_json::Value) -> DevicesSetParams {
    serde_json::from_value(json).unwrap()
}

fn id(text: &str) -> DeviceId {
    DeviceId::try_from(text.to_owned()).unwrap()
}

/// "every device of the account's log is a row; one with no role reads `profile: null` and no
/// shell; one with a role asks for the shell" (B6)
#[test]
fn the_list_holds_the_accounts_devices_with_their_role_or_none() {
    let (home, mac) = bare_account_home();
    let list = list_devices(home.path()).unwrap();
    let row = list.devices.iter().find(|row| row.id == mac).unwrap();
    assert_eq!(row.profile, None);
    assert_eq!(row.shell, Open::Known(Decision::Deny));
    assert!(row.manages.is_none());
    let local = list.devices.first().unwrap();
    assert!(local.manages.is_some(), "local manages devices");
    let work = format!("[devices.{MAC}]\nprofile = \"work\"\nfolders = [\"/code\"]\n");
    std::fs::write(home.path().join(ACCESS_FILE), work).unwrap();
    let list = list_devices(home.path()).unwrap();
    let row = list.devices.iter().find(|row| row.id == mac).unwrap();
    assert_eq!(
        row.profile
            .as_ref()
            .map(localixd_contracts::wire::NonEmpty::as_str),
        Some("work")
    );
    assert_eq!(row.shell, Open::Known(Decision::Ask));
    assert_eq!(row.folders.as_deref(), Some(&["/code".to_owned()][..]));
    assert!(list.profiles.iter().any(|name| name.as_str() == "work"));
}

/// "a manager gives a device with no role its role, its shell and folders; it takes effect at
/// the next read of the grants" (B7)
#[test]
fn set_gives_a_device_of_the_account_its_role() {
    let (home, _) = bare_account_home();
    assert_eq!(
        granted(home.path(), Capability::FilesRead),
        Some(Decision::Deny)
    );
    let params = set(serde_json::json!({
        "device": MAC, "profile": "work", "shell": "allow", "folders": ["/code"], "name": "Mac"
    }));
    set_role(home.path(), &params, &DeviceId::local()).unwrap();
    assert_eq!(
        granted(home.path(), Capability::FilesWrite),
        Some(Decision::Allow)
    );
    assert_eq!(
        granted(home.path(), Capability::TerminalsShell),
        Some(Decision::Allow)
    );
    assert_eq!(
        granted(home.path(), Capability::DevicesManage),
        Some(Decision::Deny)
    );
    let deny = set(serde_json::json!({ "device": MAC, "shell": "deny" }));
    set_role(home.path(), &deny, &DeviceId::local()).unwrap();
    assert_eq!(
        granted(home.path(), Capability::TerminalsShell),
        Some(Decision::Deny)
    );
    let access = read(home.path(), ACCESS_FILE);
    assert!(access.contains("name = \"Mac\""), "{access}");
}

/// "an unknown profile, `revoked`, `local` and a device nobody knows are refused, writing
/// nothing" (B7)
#[test]
fn set_refuses_what_access_cannot_grant() {
    let (home, _) = bare_account_home();
    for json in [
        serde_json::json!({ "device": MAC, "profile": "nope" }),
        serde_json::json!({ "device": MAC, "profile": "revoked" }),
        serde_json::json!({ "device": "local", "profile": "chat" }),
        serde_json::json!({ "device": "nobody", "profile": "chat" }),
        serde_json::json!({ "device": MAC, "shell": "allow" }),
    ] {
        let refused = set_role(home.path(), &set(json.clone()), &DeviceId::local());
        assert!(matches!(refused, Err(DevicesError::Refused(_))), "{json}");
    }
    assert_eq!(read(home.path(), ACCESS_FILE), "");
}

/// "the last device but local that manages devices is not changed out of it; the caller's own
/// device only with `self`" (B7)
#[test]
fn the_last_manager_stays_and_the_caller_lowers_itself_only_on_purpose() {
    let (home, mac) = bare_account_home();
    let text =
        format!("[devices.{MAC}]\nprofile = \"owner\"\n\n[devices.phone]\nprofile = \"owner\"\n");
    std::fs::write(home.path().join(ACCESS_FILE), text).unwrap();
    let lower = |device: &str, own: bool| {
        let mut json = serde_json::json!({ "device": device, "profile": "work" });
        if own {
            json["self"] = serde_json::json!(true);
        }
        set(json)
    };
    let by_mac = set_role(home.path(), &lower(MAC, false), &mac).unwrap_err();
    assert!(by_mac.to_string().contains("self"), "{by_mac}");
    set_role(home.path(), &lower(MAC, true), &mac).unwrap();
    let last = set_role(home.path(), &lower("phone", false), &DeviceId::local()).unwrap_err();
    assert!(
        last.to_string()
            .contains("last device that manages devices"),
        "{last}"
    );
    assert_eq!(
        granted(home.path(), Capability::FilesRead),
        Some(Decision::Allow)
    );
    let _ = id("phone");
}

/// "approval's grant writes the joined device's role here" (B5)
#[test]
fn a_device_joined_with_a_grant_has_its_role() {
    let (home, mac) = bare_account_home();
    let grant: RoleGrant = serde_json::from_value(
        serde_json::json!({ "profile": "work", "harnesses": ["claude-acp"] }),
    )
    .unwrap();
    grant_joined(home.path(), &mac, "Chrome on Mac", &grant).unwrap();
    assert_eq!(
        granted(home.path(), Capability::SessionsPrompt),
        Some(Decision::Allow)
    );
    let access = read(home.path(), ACCESS_FILE);
    assert!(access.contains("harnesses = [\"claude-acp\"]"), "{access}");
    let nope: RoleGrant = serde_json::from_value(serde_json::json!({ "profile": "nope" })).unwrap();
    assert!(grant_joined(home.path(), &mac, "Chrome on Mac", &nope).is_err());
}

/// "at the first start, a device of the account seen connecting before keeps the owner's
/// grant it had; one never seen gets nothing written; it runs once" (A3)
#[test]
fn the_migration_keeps_what_a_seen_device_of_the_account_had_once() {
    let (home, mac) = bare_account_home();
    let line = format!(
        "{{\"at\":\"2026-12-01T10:00:00.000Z\",\"event\":\"connect\",\"device\":\"{MAC}\"}}\n"
    );
    std::fs::write(home.path().join(crate::access_log::ACCESS_LOG), line).unwrap();
    assert_eq!(migrate_roles(home.path()).unwrap(), 1);
    assert_eq!(
        granted(home.path(), Capability::DevicesManage),
        Some(Decision::Allow)
    );
    std::fs::write(home.path().join(ACCESS_FILE), "").unwrap();
    assert_eq!(migrate_roles(home.path()).unwrap(), 0, "it runs once");
    assert_eq!(
        granted(home.path(), Capability::FilesRead),
        Some(Decision::Deny)
    );
    let (never, _) = bare_account_home();
    assert_eq!(migrate_roles(never.path()).unwrap(), 0);
    assert_eq!(read(never.path(), ACCESS_FILE), "");
    let _ = mac;
    let (defaulted, _) = account_home();
    let log = defaulted.path().join(crate::access_log::ACCESS_LOG);
    std::fs::write(log, read(home.path(), crate::access_log::ACCESS_LOG)).unwrap();
    let before = read(defaulted.path(), ACCESS_FILE);
    migrate_roles(defaulted.path()).unwrap();
    assert_eq!(read(defaulted.path(), ACCESS_FILE), before);
}

/// "on the machine, `devices set --profile` gives a device of the account with no role its role;
/// a change that names none is refused rather than written as a revoke" (B7)
#[test]
fn the_command_gives_a_device_with_no_role_its_role() {
    use crate::devices::{rule_device, set_device};
    use crate::devices_command::{Changes, RuleList};
    let (home, _) = bare_account_home();
    let read_only = ["files.write".to_owned()];
    let refused = rule_device(home.path(), MAC, RuleList::Deny, &read_only).unwrap_err();
    assert!(refused.to_string().contains("profile"), "{refused}");
    assert_eq!(read(home.path(), ACCESS_FILE), "");
    let work = Changes {
        profile: Some("work".to_owned()),
        ..Changes::default()
    };
    set_device(home.path(), MAC, &work).unwrap();
    assert_eq!(
        granted(home.path(), Capability::GitWrite),
        Some(Decision::Allow)
    );
    assert_eq!(
        granted(home.path(), Capability::TerminalsShell),
        Some(Decision::Ask)
    );
}

/// "`folders: null` and `harnesses: null` put a role back on every folder and harness" (B7)
#[test]
fn null_narrows_back_to_every_folder_and_harness() {
    let (home, _) = bare_account_home();
    let narrowed = set(serde_json::json!({
        "device": MAC, "profile": "work", "folders": ["/code"], "harnesses": ["claude-acp"]
    }));
    set_role(home.path(), &narrowed, &DeviceId::local()).unwrap();
    assert!(read(home.path(), ACCESS_FILE).contains("folders"));
    let every = set(serde_json::json!({ "device": MAC, "folders": null, "harnesses": null }));
    set_role(home.path(), &every, &DeviceId::local()).unwrap();
    let access = read(home.path(), ACCESS_FILE);
    assert!(
        !access.contains("folders") && !access.contains("harnesses"),
        "{access}"
    );
}

/// "a device that only views opens no shell: `viewer`, however given, denies it and forgets a
/// remembered allow" (roles, b)
#[test]
fn viewer_denies_the_shell_however_it_is_given() {
    let (home, mac) = bare_account_home();
    let allowed = set(serde_json::json!({ "device": MAC, "profile": "work", "shell": "allow" }));
    set_role(home.path(), &allowed, &DeviceId::local()).unwrap();
    assert_eq!(
        granted(home.path(), Capability::TerminalsShell),
        Some(Decision::Allow)
    );
    let viewer = set(serde_json::json!({ "device": MAC, "profile": "viewer" }));
    set_role(home.path(), &viewer, &DeviceId::local()).unwrap();
    assert_eq!(
        granted(home.path(), Capability::TerminalsShell),
        Some(Decision::Deny)
    );
    let grant: RoleGrant =
        serde_json::from_value(serde_json::json!({ "profile": "viewer" })).unwrap();
    grant_joined(home.path(), &mac, "Chrome on Mac", &grant).unwrap();
    assert_eq!(
        granted(home.path(), Capability::TerminalsShell),
        Some(Decision::Deny)
    );
    let work = crate::devices_command::Changes {
        profile: Some("work".to_owned()),
        ..crate::devices_command::Changes::default()
    };
    crate::devices::set_device(home.path(), MAC, &work).unwrap();
    crate::devices::rule_device(
        home.path(),
        MAC,
        crate::devices_command::RuleList::Allow,
        &["terminals.shell".to_owned()],
    )
    .unwrap();
    let viewer = crate::devices_command::Changes {
        profile: Some("viewer".to_owned()),
        ..crate::devices_command::Changes::default()
    };
    crate::devices::set_device(home.path(), MAC, &viewer).unwrap();
    assert_eq!(
        granted(home.path(), Capability::TerminalsShell),
        Some(Decision::Deny)
    );
}

/// "a device does not loosen its own shell: allowing it is another manager's word; tightening
/// it is its own" (roles, c)
#[test]
fn a_device_does_not_allow_its_own_shell() {
    let (home, mac) = bare_account_home();
    let owner = set(serde_json::json!({ "device": MAC, "profile": "owner" }));
    set_role(home.path(), &owner, &DeviceId::local()).unwrap();
    let allow = set(serde_json::json!({ "device": MAC, "shell": "allow" }));
    let refused = set_role(home.path(), &allow, &mac).unwrap_err();
    assert!(matches!(refused, DevicesError::Refused(_)), "{refused}");
    assert_eq!(
        granted(home.path(), Capability::TerminalsShell),
        Some(Decision::Ask)
    );
    let deny = set(serde_json::json!({ "device": MAC, "shell": "deny" }));
    set_role(home.path(), &deny, &mac).unwrap();
    assert_eq!(
        granted(home.path(), Capability::TerminalsShell),
        Some(Decision::Deny)
    );
    set_role(home.path(), &allow, &DeviceId::local()).unwrap();
    assert_eq!(
        granted(home.path(), Capability::TerminalsShell),
        Some(Decision::Allow)
    );
}
