//! A device the relay brings to a machine that admits by account (`docs/trust.md`, "By account"):
//! its key is kept as a device of its own, with the owner's role and a terminal (TERM-149), unless
//! `[defaults] account_profile` names another role; a key held already keeps its device and its
//! narrower line; a device revoked here stays out (S1).

use std::sync::mpsc;
use std::time::Duration;

use super::super::edit::change_access;
use super::super::{
    DevicesError, KeyRefusal, add_browser, admit_by_account, read_view, revoke_device,
    revoked_words, set_role,
};
use super::{KEY, OTHER, env, read};
use localixd_config::access::DeviceName;
use localixd_contracts::access::{Capability, Decision};

#[test]
fn a_device_of_the_account_gets_everything_and_a_terminal() {
    let home = tempfile::tempdir().unwrap();
    let device = admit_by_account(home.path(), &KEY).unwrap();
    assert!(device.as_str().starts_with("acct-"), "{device}");
    let view = read_view(home.path(), &env()).unwrap();
    let grant = view.device_of(&KEY).unwrap();
    assert_eq!(grant.device, device);
    assert_eq!(
        grant.decisions.of(Capability::TerminalsShell),
        Decision::Allow
    );
    assert_eq!(
        grant.decisions.of(Capability::AccountManage),
        Decision::Allow
    );
    let access = read(home.path(), "access.toml");
    assert!(access.contains("profile = \"owner\""), "{access}");
    // Again: the same device, nothing written twice.
    assert_eq!(admit_by_account(home.path(), &KEY).unwrap(), device);
    assert_eq!(read(home.path(), "access.toml"), access);
}

#[test]
fn the_persons_default_role_for_the_account_is_given_instead() {
    let home = tempfile::tempdir().unwrap();
    let access = "[defaults]\naccount_profile = \"chat\"\n";
    std::fs::write(home.path().join("access.toml"), access).unwrap();
    admit_by_account(home.path(), &KEY).unwrap();
    let grant = read_view(home.path(), &env())
        .unwrap()
        .device_of(&KEY)
        .unwrap();
    assert_ne!(
        grant.decisions.of(Capability::TerminalsShell),
        Decision::Allow
    );
    assert_eq!(
        grant.decisions.of(Capability::AccountManage),
        Decision::Deny
    );
}

#[test]
fn a_device_revoked_here_stays_out() {
    let home = tempfile::tempdir().unwrap();
    let device = admit_by_account(home.path(), &KEY).unwrap();
    revoke_device(home.path(), &device).unwrap();
    assert!(
        read_view(home.path(), &env())
            .unwrap()
            .device_of(&KEY)
            .is_err()
    );
}

/// "a code gives its own profile: a key kept from the account is not let in by one, and nothing
/// is written; a key an invite paired keeps its device"
#[test]
fn a_code_pairs_no_key_the_account_let_in() {
    let home = tempfile::tempdir().unwrap();
    admit_by_account(home.path(), &KEY).unwrap();
    let kept = |name| read(home.path(), name);
    let (access, devices) = (kept("access.toml"), kept("devices.json"));
    let refused = add_browser(home.path(), &KEY, "Guest", "chat");
    assert!(
        matches!(refused, Err(DevicesError::Refused(_))),
        "{refused:?}"
    );
    assert_eq!(kept("access.toml"), access);
    assert_eq!(kept("devices.json"), devices);
    let paired = add_browser(home.path(), &OTHER, "Phone", "chat").unwrap();
    let again = add_browser(home.path(), &OTHER, "Phone", "owner").unwrap();
    assert_eq!(paired, again);
}

/// "changes to access's files are made one after the other: a revoke made while another change is
/// under way holds once both are done"
#[test]
fn a_revoke_beside_another_change_holds() {
    let home = tempfile::tempdir().unwrap();
    let device = admit_by_account(home.path(), &KEY).unwrap();
    let (done, revoked) = mpsc::sync_channel(1);
    std::thread::scope(|scope| {
        change_access(home.path(), |config| {
            let (home, id) = (home.path(), device.clone());
            scope.spawn(move || {
                revoke_device(home, &id).unwrap();
                done.send(()).unwrap();
            });
            // The revoke either lands inside this change or waits for it to end.
            let _waits = revoked.recv_timeout(Duration::from_millis(200));
            let entry = config.devices.get_mut(&device).unwrap();
            entry.name = DeviceName::try_from("Renamed".to_owned()).ok();
            Ok(())
        })
        .unwrap();
    });
    let view = read_view(home.path(), &env()).unwrap();
    assert_eq!(view.device_of(&KEY), Err(KeyRefusal::Revoked));
}

/// "a change asked by a device is refused once that device no longer manages devices, its own
/// line included" (S1)
#[test]
fn a_device_revoked_changes_no_role() {
    let home = tempfile::tempdir().unwrap();
    let device = admit_by_account(home.path(), &KEY).unwrap();
    let other = admit_by_account(home.path(), &OTHER).unwrap();
    revoke_device(home.path(), &device).unwrap();
    for changed in [&device, &other] {
        let params = serde_json::json!({ "device": changed.as_str(), "profile": "owner" });
        let params = serde_json::from_value(params).unwrap();
        let answered = set_role(home.path(), &params, &device);
        assert!(
            matches!(answered, Err(DevicesError::Refused(_))),
            "{changed}: {answered:?}"
        );
    }
    let view = read_view(home.path(), &env()).unwrap();
    assert_eq!(view.device_of(&KEY), Err(KeyRefusal::Revoked));
}

/// "a revoke refuses a device's key; a device of the account signed in there may come with a new
/// one, so the person is told what keeps it out for good"
#[test]
fn a_revoke_of_a_device_of_the_account_says_what_ends_its_access() {
    let home = tempfile::tempdir().unwrap();
    let device = admit_by_account(home.path(), &KEY).unwrap();
    let said = revoked_words(&device, 1);
    assert!(
        said.starts_with(&format!("revoked {device} (1 token)\n")),
        "{said}"
    );
    assert!(
        said.contains("sign it out of your Localix Account"),
        "{said}"
    );
    let paired = add_browser(home.path(), &OTHER, "Phone", "chat").unwrap();
    assert_eq!(
        revoked_words(&paired, 2),
        format!("revoked {paired} (2 tokens)")
    );
}
