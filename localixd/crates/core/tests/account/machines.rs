//! The account's other machines through the whole core (`_ai.localix/machines/list`): it asks
//! `account.manage`, and the keeper's answer reaches the caller as the contract says (a refusal
//! `-32600`). Which of them may be reached is the trust log's (`account/trust.rs`).

use localixd_contracts::access::{ACCESS_REFUSED, DeviceGrant};
use localixd_contracts::ext::machines::{AccountMachine, MachineId, MachinesListResult};
use localixd_core::{AccountAnswer, AccountAsk};
use serde_json::json;

use super::{Keeper, Rig, chat};

const OTHER: &str = "34750f98bd59fcfc946da45aaabe933b";

fn other() -> MachineId {
    MachineId::try_from(OTHER.to_owned()).unwrap()
}

/// The test keeper's answer to a machines call: signed in, it knows one machine; signed out, it
/// refuses.
pub(super) fn keep(keeper: Keeper, call: &AccountAsk) -> AccountAnswer {
    let signed_in = matches!(keeper, Keeper::SignedIn);
    match call {
        AccountAsk::Machines if signed_in => {
            AccountAnswer::Machines(Box::new(MachinesListResult {
                machines: vec![AccountMachine {
                    device: other(),
                    name: "studio".to_owned(),
                    hostname: "studio.local".to_owned(),
                    version: "0.8.0".to_owned(),
                    since: None,
                }],
                meta: None,
            }))
        }
        AccountAsk::Machines
        | AccountAsk::Trust(_)
        | AccountAsk::Status
        | AccountAsk::Begin(_)
        | AccountAsk::Cancel(_)
        | AccountAsk::SignOut
        | AccountAsk::Remote(_) => AccountAnswer::Refused("not signed in".to_owned()),
    }
}

/// "a list needs account.manage; the keeper is never asked"
#[test]
fn a_device_without_account_manage_may_not_reach_the_machines() {
    let mut rig = Rig::new(Keeper::SignedIn);
    let conn = rig.client(chat());
    let (code, ..) = rig
        .call(conn, "_ai.localix/machines/list", json!({}))
        .unwrap_err();
    assert_eq!(code, ACCESS_REFUSED);
    assert_eq!(rig.asked, [], "the keeper heard nothing");
}

/// "the owner is answered the relay's list"
#[test]
fn the_owner_lists_the_machines() {
    let mut rig = Rig::new(Keeper::SignedIn);
    let conn = rig.client(DeviceGrant::owner());
    let list = rig
        .call(conn, "_ai.localix/machines/list", json!({}))
        .unwrap();
    let machine = json!({ "device": OTHER, "name": "studio", "hostname": "studio.local",
                          "version": "0.8.0" });
    assert_eq!(list, json!({ "machines": [machine] }));
    assert_eq!(rig.asked, [AccountAsk::Machines]);
}

/// "signed out is an invalid request"
#[test]
fn signed_out_the_list_is_an_invalid_request() {
    let mut rig = Rig::new(Keeper::Runs);
    let conn = rig.client(DeviceGrant::owner());
    let (code, message, _) = rig
        .call(conn, "_ai.localix/machines/list", json!({}))
        .unwrap_err();
    assert_eq!(
        (code, message.as_str()),
        (-32600, "Invalid request: not signed in")
    );
}
