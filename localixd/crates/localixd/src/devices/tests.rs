//! The devices' files: a browser's id and its clashes, a key already held, revokes and their
//! counts, the list's rows and order, and what access says of a browser's key.

use std::collections::BTreeMap;
use std::path::Path;

use localixd_contracts::ids::DeviceId;
use localixd_contracts::time::Timestamp;
use tempfile::TempDir;

use super::change::add_browser_at;
use super::*;

const KEY: [u8; 32] = [7; 32];
const OTHER: [u8; 32] = [9; 32];

fn at(text: &str) -> Timestamp {
    Timestamp::try_from(text.to_owned()).unwrap()
}

fn read(home: &Path, name: &str) -> String {
    std::fs::read_to_string(home.join(name)).unwrap_or_default()
}

fn browser(home: &Path, key: &[u8; 32], profile: &str) -> Result<DeviceId, DevicesError> {
    add_browser_at(
        &Changing::begin(home)?,
        key,
        "Chrome on Mac",
        profile,
        at("2026-11-28T10:00:00.000Z"),
    )
}

fn env() -> BTreeMap<String, String> {
    BTreeMap::from([("HOME".to_owned(), "/nonexistent/person".to_owned())])
}

#[test]
fn a_browser_is_web_and_eight_hex_of_its_keys_hash() {
    let home = TempDir::new().unwrap();
    let id = browser(home.path(), &KEY, "chat").unwrap();
    let hash = hex::key_hash(&KEY);
    assert_eq!(id.as_str(), format!("web-{}", hash.get(..8).unwrap()));
    let access = read(home.path(), ACCESS_FILE);
    assert!(access.contains(&format!("[devices.{id}]")), "{access}");
    assert!(access.contains("profile = \"chat\""), "{access}");
    let file = DevicesFile::parse(&read(home.path(), DEVICES_FILE)).unwrap();
    let held = file.keys.values().next().unwrap();
    assert_eq!(held.device, id);
    assert_eq!(held.public.as_str(), encode_hex(&KEY));
}

#[test]
fn a_clash_takes_one_more_character() {
    let home = TempDir::new().unwrap();
    let hash = hex::key_hash(&KEY);
    let taken = format!(
        "# the person's note\n[devices.web-{}]\nprofile = \"viewer\"\n",
        hash.get(..8).unwrap()
    );
    std::fs::write(home.path().join(ACCESS_FILE), &taken).unwrap();
    let id = browser(home.path(), &KEY, "chat").unwrap();
    assert_eq!(id.as_str(), format!("web-{}", hash.get(..9).unwrap()));
    let access = read(home.path(), ACCESS_FILE);
    assert!(access.starts_with("# the person's note\n"), "{access}");
}

#[test]
fn a_key_already_held_keeps_its_device() {
    let home = TempDir::new().unwrap();
    let first = browser(home.path(), &KEY, "chat").unwrap();
    let access = read(home.path(), ACCESS_FILE);
    let again = browser(home.path(), &KEY, "owner").unwrap();
    assert_eq!(first, again);
    assert_eq!(read(home.path(), ACCESS_FILE), access);
}

#[test]
fn a_profile_access_does_not_know_is_refused() {
    let home = TempDir::new().unwrap();
    let error = browser(home.path(), &KEY, "nope").unwrap_err();
    assert_eq!(
        error.to_string(),
        "no profile nope; one of owner, full, work, chat, approver, viewer"
    );
    assert_eq!(read(home.path(), DEVICES_FILE), "");
}

#[test]
fn a_revoke_counts_tokens_and_keys_and_takes_the_entry() {
    let home = TempDir::new().unwrap();
    let id = browser(home.path(), &KEY, "chat").unwrap();
    let mut file = DevicesFile::parse(&read(home.path(), DEVICES_FILE)).unwrap();
    let token = serde_json::json!({ "device": id, "created": "2026-11-28T09:00:00.000Z" });
    file.tokens.insert(
        serde_json::from_value(serde_json::json!("ab".repeat(32))).unwrap(),
        serde_json::from_value(token).unwrap(),
    );
    write_devices(&Changing::begin(home.path()).unwrap(), &file).unwrap();
    assert_eq!(revoke_device(home.path(), &id).unwrap(), 2);
    assert!(!read(home.path(), ACCESS_FILE).contains(id.as_str()));
    let file = DevicesFile::parse(&read(home.path(), DEVICES_FILE)).unwrap();
    assert!(file.tokens.is_empty() && file.keys.is_empty());
    let again = revoke_device(home.path(), &id).unwrap_err();
    assert_eq!(again.to_string(), format!("no device {id}"));
    let local = revoke_device(home.path(), &DeviceId::local()).unwrap_err();
    assert_eq!(
        local.to_string(),
        "local is this machine; narrow it with devices set or deny, it cannot go"
    );
}

/// An unlisted `local` may open a shell (S4: only the person's programs reach its socket); a
/// change to it lists it with what it had, so narrowing one thing does not take the shell away.
#[test]
fn local_listed_by_a_change_keeps_its_shell() {
    use localixd_config::access::AccessConfig;
    use localixd_contracts::access::{Capability, Decision};
    let home = TempDir::new().unwrap();
    rule_device(
        home.path(),
        "local",
        Decision::Deny,
        &[Capability::DaemonUpdate],
    )
    .unwrap();
    let config = AccessConfig::parse(&read(home.path(), ACCESS_FILE)).unwrap();
    let today = localixd_contracts::time::Date::try_from("2026-12-07".to_owned()).unwrap();
    let grant = config
        .local_grant(
            &today,
            localixd_config::access::Reals {
                paths: crate::platform::paths(),
                real: &|folder: &str| folder.to_owned(),
            },
        )
        .unwrap();
    assert_eq!(
        grant.decisions.of(Capability::TerminalsShell),
        Decision::Allow
    );
    assert_eq!(grant.decisions.of(Capability::DaemonUpdate), Decision::Deny);
}

#[test]
fn a_device_listed_with_nothing_paired_is_revoked_with_none() {
    let home = TempDir::new().unwrap();
    std::fs::write(
        home.path().join(ACCESS_FILE),
        "[devices.phone]\nprofile = \"chat\"\n",
    )
    .unwrap();
    let phone = DeviceId::try_from("phone".to_owned()).unwrap();
    assert_eq!(revoke_device(home.path(), &phone).unwrap(), 0);
    assert!(!read(home.path(), ACCESS_FILE).contains("phone"));
}

#[test]
fn the_list_is_local_first_then_the_files_devices() {
    let home = TempDir::new().unwrap();
    let toml = "[devices.phone]\nprofile = \"chat\"\nname = \"Phone\"\nexpires = \"2027-01-01\"\n";
    std::fs::write(home.path().join(ACCESS_FILE), toml).unwrap();
    let web = browser(home.path(), &KEY, "owner").unwrap();
    let list = list_devices(home.path()).unwrap();
    let ids: Vec<&str> = list.devices.iter().map(|row| row.id.as_str()).collect();
    assert_eq!(ids, ["local", "phone", web.as_str()]);
    let local = &list.devices[0];
    assert_eq!(
        (
            local.name.as_str(),
            local
                .profile
                .as_ref()
                .map_or("", localixd_contracts::wire::NonEmpty::as_str)
        ),
        ("This machine", "owner")
    );
    assert!(local.fingerprint.is_none() && local.created.is_none());
    let phone = &list.devices[1];
    assert_eq!(phone.expires.as_ref().unwrap().as_str(), "2027-01-01");
    let browser_row = &list.devices[2];
    let print = browser_row.fingerprint.as_deref().unwrap();
    assert_eq!(print.len(), 19, "{print}");
    assert_eq!(
        browser_row.created.as_ref().unwrap().as_str(),
        "2026-11-28T10:00:00.000Z"
    );
    assert!(list.devices.iter().all(|row| row.last_seen.is_none()));
    let profiles: Vec<&str> = list
        .profiles
        .iter()
        .map(localixd_contracts::wire::NonEmpty::as_str)
        .collect();
    assert_eq!(
        profiles,
        ["owner", "full", "work", "chat", "approver", "viewer"]
    );
}

#[test]
fn the_view_names_a_paired_key_and_refuses_the_rest() {
    let home = TempDir::new().unwrap();
    let web = browser(home.path(), &KEY, "chat").unwrap();
    let view = read_view(home.path(), &env()).unwrap();
    assert_eq!(view.grants[0].device, DeviceId::local());
    assert_eq!(view.device_of(&KEY).unwrap().device, web);
    assert_eq!(view.device_of(&OTHER), Err(KeyRefusal::UnknownKey));
    // Its entry gone by hand, the key still held: revoked.
    std::fs::write(home.path().join(ACCESS_FILE), "").unwrap();
    let view = read_view(home.path(), &env()).unwrap();
    assert_eq!(view.device_of(&KEY), Err(KeyRefusal::Revoked));
}

#[test]
fn an_expired_device_is_not_let_in() {
    let home = TempDir::new().unwrap();
    let toml = "[devices.old]\nprofile = \"chat\"\nexpires = \"2020-01-01\"\n\n[devices.phone]\nprofile = \"chat\"\n";
    std::fs::write(home.path().join(ACCESS_FILE), toml).unwrap();
    let grants = crate::access::AccessFile::read(home.path(), &env())
        .unwrap()
        .grants();
    let ids: Vec<&str> = grants.iter().map(|grant| grant.device.as_str()).collect();
    assert_eq!(ids, ["local", "browser", "phone"]);
}

#[test]
fn a_device_of_the_account_is_ruled_from_what_it_may_do_and_an_unknown_one_is_refused() {
    use localixd_config::access::AccessConfig;
    use localixd_contracts::access::{Capability, Decision};
    let home = TempDir::new().unwrap();
    let id = "4c769ca19f77fc7b0d96762d31be401f";
    let trust = home.path().join(crate::trust::TRUST_FOLDER);
    std::fs::create_dir_all(&trust).unwrap();
    let log = serde_json::json!({
        "account": "person-1",
        "entries": [],
        "devices": [{ "device": id, "noise": base64url(&KEY), "name": "Chrome on Mac" }],
    });
    std::fs::write(trust.join(crate::trust::LOG_FILE), log.to_string()).unwrap();
    let today = localixd_contracts::time::Date::try_from("2026-12-13".to_owned()).unwrap();
    let reals = localixd_config::access::Reals {
        paths: crate::platform::paths(),
        real: &|folder: &str| folder.to_owned(),
    };
    let device = DeviceId::try_from(id.to_owned()).unwrap();
    // Unlisted, with the account's devices given `owner`, it asks for a shell: the machine's
    // owner answers it.
    let defaults = "[defaults]\naccount_profile = \"owner\"\n";
    std::fs::write(home.path().join(ACCESS_FILE), defaults).unwrap();
    let unlisted = AccessConfig::parse(defaults).unwrap();
    let asked = unlisted
        .account_grant(&device, "Chrome on Mac", &today, reals)
        .unwrap();
    assert_eq!(
        asked.decisions.of(Capability::TerminalsShell),
        Decision::Ask
    );
    let shell = [Capability::TerminalsShell];
    rule_device(home.path(), id, Decision::Allow, &shell).unwrap();
    let config = AccessConfig::parse(&read(home.path(), ACCESS_FILE)).unwrap();
    let grant = config
        .account_grant(&device, "Chrome on Mac", &today, reals)
        .unwrap();
    assert_eq!(grant.name, "Chrome on Mac");
    assert_eq!(
        grant.decisions.of(Capability::TerminalsShell),
        Decision::Allow
    );
    // What the account's devices may do unlisted stays: the owner's profile.
    assert_eq!(grant.decisions.of(Capability::FilesWrite), Decision::Allow);
    let unknown = rule_device(home.path(), &"a".repeat(32), Decision::Allow, &shell);
    assert!(matches!(unknown, Err(DevicesError::Refused(_))));
}

#[path = "tests/by_account.rs"]
mod by_account;
mod enrol;
#[path = "tests/revoked.rs"]
mod revoked;
#[path = "tests/roles.rs"]
mod roles;

#[test]
fn a_removed_devices_role_is_forgotten_and_a_revoked_line_stays() {
    let home = TempDir::new().unwrap();
    let path = home.path().join(ACCESS_FILE);
    let kept = "# the person's note\n[devices.aa]\nprofile = \"revoked\"\n\n\
                [devices.cc]\nprofile = \"chat\"\n";
    std::fs::write(
        &path,
        format!("{kept}\n[devices.bb]\nprofile = \"owner\"\n"),
    )
    .unwrap();
    let id = |text: &str| DeviceId::try_from(text.to_owned()).unwrap();
    forget_roles(home.path(), &[id("aa"), id("bb"), id("dd")]).unwrap();
    let after = read(home.path(), ACCESS_FILE);
    let config = AccessConfig::parse(&after).unwrap();
    let left: Vec<&str> = config.devices.keys().map(DeviceId::as_str).collect();
    assert_eq!(left, ["aa", "cc"], "{after}");
    assert!(after.contains("# the person's note"), "{after}");
    // With no line to take out, the file is not written.
    let same = std::fs::metadata(&path).unwrap().modified().unwrap();
    forget_roles(home.path(), &[id("aa"), id("dd")]).unwrap();
    assert_eq!(std::fs::metadata(&path).unwrap().modified().unwrap(), same);
}
