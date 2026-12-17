//! Remote access through the whole core (`_ai.localix/remote/set`, `docs/link.md`, "Remote
//! access"): it asks `account.manage`, and only a client on this machine (`local`) may turn it
//! on or off; a device that came another way is refused before the keeper hears anything.

use localixd_contracts::access::{ACCESS_REFUSED, DeviceGrant};
use localixd_core::AccountAsk;
use serde_json::json;

use super::{Keeper, Rig, chat};

/// "only a client on this machine may turn remote access on or off"
#[test]
fn the_person_at_this_machine_turns_remote_access_on_and_off() {
    let mut rig = Rig::new(Keeper::SignedIn);
    let conn = rig.client(DeviceGrant::local());
    let on = rig.call(conn, "_ai.localix/remote/set", json!({ "on": true }));
    assert_eq!(on.unwrap(), json!({}));
    let off = rig.call(conn, "_ai.localix/remote/set", json!({ "on": false }));
    assert_eq!(off.unwrap(), json!({}));
    assert_eq!(
        rig.asked,
        [AccountAsk::Remote(true), AccountAsk::Remote(false)]
    );
}

/// "a device that came through the relay would end its own connection: -32003 not-here" (S1)
#[test]
fn a_device_from_afar_may_not_turn_remote_access_off() {
    let mut rig = Rig::new(Keeper::SignedIn);
    let phone = localixd_contracts::ids::DeviceId::try_from("acct-34750f98".to_owned()).unwrap();
    let conn = rig.client(DeviceGrant {
        device: phone,
        ..DeviceGrant::owner()
    });
    let (code, message, data) = rig
        .call(conn, "_ai.localix/remote/set", json!({ "on": false }))
        .unwrap_err();
    assert_eq!(code, ACCESS_REFUSED);
    assert!(message.contains("on the computer itself"), "{message}");
    assert_eq!(
        data,
        json!({ "reason": "not-here", "capability": "account.manage" })
    );
    assert_eq!(rig.asked, [], "the keeper heard nothing");
}

/// "it needs account.manage"
#[test]
fn a_device_without_account_manage_may_not_turn_remote_access_on() {
    let mut rig = Rig::new(Keeper::SignedIn);
    let conn = rig.client(chat());
    let (code, ..) = rig
        .call(conn, "_ai.localix/remote/set", json!({ "on": true }))
        .unwrap_err();
    assert_eq!(code, ACCESS_REFUSED);
    assert_eq!(rig.asked, []);
}
