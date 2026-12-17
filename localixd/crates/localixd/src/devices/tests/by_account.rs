//! A device the relay brings to a machine that admits by account (`docs/trust.md`, "By account"):
//! its key is kept as a device of its own, with the owner's role and a terminal (TERM-149), unless
//! `[defaults] account_profile` names another role; a key held already keeps its device and its
//! narrower line; a device revoked here stays out (S1).

use super::super::{admit_by_account, read_view};
use super::{KEY, env, read};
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
    super::super::revoke_device(home.path(), &device).unwrap();
    assert!(
        read_view(home.path(), &env())
            .unwrap()
            .device_of(&KEY)
            .is_err()
    );
}
