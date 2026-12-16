//! A device's role over the protocol (`docs/devices.md`, "Roles"): a device of the account with
//! no role connects and is refused `no-role` wherever a capability is needed; a manager changes a
//! device's grant with `_ai.localix/devices/set` through the keeper, never `local`'s; the list
//! marks the caller's own row and keeps rows with no role from a client of protocol 5; managers
//! hear `_ai.localix/devices/changed`; `initialize` says roles are taken to a client of 6.

use localixd_contracts::access::ACCESS_REFUSED;
use serde_json::json;

use super::rig::{Daemon, chat, no_role, owner, roleless};

/// "a device with no role connects, reads what is free, and is refused no-role elsewhere" (A2)
#[test]
fn a_device_with_no_role_is_refused_no_role() {
    let mut daemon = Daemon::new(true);
    let (conn, hello) = daemon.speaking(no_role("4c769ca19f77fc7b0d96762d31be401f"), 6);
    let access = &hello["_meta"]["ai.localix/daemon"]["access"];
    assert_eq!(access["noRole"], json!(true));
    assert!(
        daemon
            .call(conn, "_ai.localix/devices/list", json!({}))
            .is_ok()
    );
    let revoke = json!({ "device": "phone" });
    let error = daemon
        .call(conn, "_ai.localix/devices/revoke", revoke)
        .unwrap_err();
    assert_eq!(i32::from(error.code), ACCESS_REFUSED);
    let data = serde_json::to_value(&error).unwrap()["data"].clone();
    assert_eq!(
        data,
        json!({ "reason": "no-role", "capability": "devices.manage" })
    );
    assert!(daemon.keeper_untouched());
}

/// "a manager's change goes to the keeper with who made it, and the grants are read before the
/// answer" (B7)
#[test]
fn a_manager_sets_a_devices_grant_through_the_keeper() {
    let mut daemon = Daemon::new(true);
    let conn = daemon.client(owner("web-0a1b2c3d"));
    let set =
        json!({ "device": "phone", "profile": "work", "shell": "deny", "folders": ["/code"] });
    let answer = daemon.call(conn, "_ai.localix/devices/set", set.clone());
    assert_eq!(answer.unwrap(), json!({}));
    let (params, by) = daemon.keeper.set.first().unwrap();
    assert_eq!(serde_json::to_value(params).unwrap(), set);
    assert_eq!(by, "web-0a1b2c3d");
}

/// "local is the machine's own and is not set from a client; a device that does not manage
/// devices may not set one; the keeper's refusal is the caller's" (B7)
#[test]
fn local_a_non_manager_and_the_keepers_refusal_are_refused() {
    let mut daemon = Daemon::new(true);
    let conn = daemon.client(owner("web-0a1b2c3d"));
    let local = json!({ "device": "local", "profile": "chat" });
    let error = daemon
        .call(conn, "_ai.localix/devices/set", local)
        .unwrap_err();
    assert_eq!(i32::from(error.code), -32602);
    let phone = daemon.client(chat("phone"));
    let error = daemon
        .call(
            phone,
            "_ai.localix/devices/set",
            json!({ "device": "phone", "profile": "owner" }),
        )
        .unwrap_err();
    assert_eq!(i32::from(error.code), ACCESS_REFUSED);
    assert!(daemon.keeper_untouched());
    let why = "the last device that manages devices stays: let another manage them first";
    daemon.keeper.refuse_sets = Some(why.to_owned());
    let lower = json!({ "device": "web-0a1b2c3d", "profile": "chat", "self": true });
    let error = daemon
        .call(conn, "_ai.localix/devices/set", lower)
        .unwrap_err();
    assert_eq!(error.message, format!("Invalid params: {why}"));
}

/// "a client of protocol 6 sees the account's devices with no role; one of 5 does not, as its
/// rows always had a profile" (B6)
#[test]
fn rows_with_no_role_reach_a_client_of_protocol_6_alone() {
    let mut daemon = Daemon::new(true);
    daemon.keeper.list.devices.push(roleless(
        "4c769ca19f77fc7b0d96762d31be401f",
        "Chrome on Mac",
    ));
    let (new, hello) = daemon.speaking(owner("local"), 6);
    assert_eq!(
        hello["_meta"]["ai.localix/daemon"]["devices"],
        json!({ "roles": true })
    );
    let listed = daemon
        .call(new, "_ai.localix/devices/list", json!({}))
        .unwrap();
    assert_eq!(listed["devices"].as_array().unwrap().len(), 4);
    assert_eq!(listed["devices"][3]["profile"], json!(null));
    let (old, hello) = daemon.speaking(owner("local"), 5);
    assert!(hello["_meta"]["ai.localix/daemon"].get("devices").is_none());
    let listed = daemon
        .call(old, "_ai.localix/devices/list", json!({}))
        .unwrap();
    assert_eq!(listed["devices"].as_array().unwrap().len(), 3);
}

/// "a change of the grants is told to the managers, not to the other devices" (B8)
#[test]
fn managers_hear_that_the_devices_changed() {
    let mut daemon = Daemon::new(true);
    let manager = daemon.client(owner("local"));
    let phone = daemon.client(chat("phone"));
    daemon.regrant(vec![owner("local"), chat("phone")]);
    assert_eq!(
        daemon.told(manager, "_ai.localix/devices/changed"),
        [json!({})]
    );
    assert_eq!(
        daemon.told(phone, "_ai.localix/devices/changed"),
        Vec::<serde_json::Value>::new()
    );
}

/// "a device given a role hears its new grant on its open connection, and its calls work from
/// then on" (B8)
#[test]
fn a_device_given_a_role_hears_it_and_works() {
    let mut daemon = Daemon::new(true);
    let mac = "4c769ca19f77fc7b0d96762d31be401f";
    let (conn, _) = daemon.speaking(no_role(mac), 6);
    daemon.regrant(vec![owner("local"), owner(mac)]);
    let told = daemon.told(conn, "_ai.localix/access/changed");
    assert_eq!(told.len(), 1);
    assert!(told[0]["access"].get("noRole").is_none());
    assert_eq!(
        told[0]["access"]["decisions"]["devices.manage"],
        json!("allow")
    );
    let listed = daemon.call(
        conn,
        "_ai.localix/devices/revoke",
        json!({ "device": "phone" }),
    );
    assert!(listed.is_ok());
}
