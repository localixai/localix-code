//! A watcher whose device is narrowed out of a session (its folder or its harness, S1) is sent
//! nothing more of it, though its connection stays and it still may read sessions elsewhere: an
//! update goes to a watcher only while its grant covers the session, not only while it may read
//! sessions at all.

use localixd_contracts::access::DeviceGrant;
use localixd_contracts::ids::HarnessId;
use localixd_core::Input;

use crate::rig::Rig;
use crate::updates::said;

/// The owner watches a session of the harness `fake` in `/work`; the grant becomes `narrowed`;
/// how many updates of the session it is sent after.
fn updates_after(narrowed: DeviceGrant) -> usize {
    let mut rig = Rig::new();
    let conn = rig.client();
    rig.new_session(conn, "t-1");
    rig.update("t-1", &said("m1", "before"));
    assert_eq!(
        Rig::updates(&rig.drain(conn)).len(),
        1,
        "a watcher is sent it"
    );
    rig.feed(Input::Grants(vec![narrowed]));
    rig.drain(conn);
    rig.update("t-1", &said("m2", "after"));
    Rig::updates(&rig.drain(conn)).len()
}

#[test]
fn a_watcher_narrowed_out_of_a_sessions_folder_is_sent_none_of_its_updates() {
    let narrowed = DeviceGrant {
        folders: Some(vec!["/elsewhere".to_owned()]),
        ..DeviceGrant::owner()
    };
    assert_eq!(updates_after(narrowed), 0);
}

#[test]
fn a_watcher_narrowed_out_of_a_sessions_harness_is_sent_none_of_its_updates() {
    let narrowed = DeviceGrant {
        harnesses: Some(vec![HarnessId::try_from("other".to_owned()).unwrap()]),
        ..DeviceGrant::owner()
    };
    assert_eq!(updates_after(narrowed), 0);
}

#[test]
fn a_watcher_still_granted_the_session_is_sent_its_updates() {
    let kept = DeviceGrant {
        folders: Some(vec!["/work".to_owned()]),
        ..DeviceGrant::owner()
    };
    assert_eq!(updates_after(kept), 1);
}
