//! The account's other machines through the whole core (`_ai.localix/machines/list` and
//! `pair`): both ask `account.manage`, the keeper hears the machine and the code as given, and
//! its answers reach the caller as the contract says (a refusal `-32600`, a code that is not one
//! `-32602`).

use localixd_contracts::access::{ACCESS_REFUSED, DeviceGrant};
use localixd_contracts::ext::machines::{
    AccountMachine, MachineId, MachinesListResult, MachinesPairResult,
};
use localixd_core::{AccountAnswer, AccountAsk};
use serde_json::json;

use super::{Keeper, Rig, chat};

const OTHER: &str = "34750f98bd59fcfc946da45aaabe933b";

fn other() -> MachineId {
    MachineId::try_from(OTHER.to_owned()).unwrap()
}

/// The test keeper's answer to a machines call: signed in, it knows one machine and takes the
/// code `good`; signed out, it refuses both.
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
                    paired: false,
                }],
                meta: None,
            }))
        }
        AccountAsk::Pair { code, .. } if code == "not-a-code" => {
            AccountAnswer::Unusable("not a pairing code".to_owned())
        }
        AccountAsk::Pair { device, .. } if signed_in => {
            AccountAnswer::Paired(Box::new(MachinesPairResult {
                device: device.clone(),
                fingerprint: "ABCD-EFGH-IJKL-MNOP".to_owned(),
                meta: None,
            }))
        }
        AccountAsk::Machines
        | AccountAsk::Pair { .. }
        | AccountAsk::Status
        | AccountAsk::Begin(_)
        | AccountAsk::Cancel(_)
        | AccountAsk::SignOut => AccountAnswer::Refused("not signed in".to_owned()),
    }
}

/// "a list and a pairing need account.manage; the keeper is never asked"
#[test]
fn a_device_without_account_manage_may_not_reach_the_machines() {
    let mut rig = Rig::new(Keeper::SignedIn);
    let conn = rig.client(chat());
    let pair = json!({ "device": OTHER, "code": "good" });
    for (method, params) in [
        ("_ai.localix/machines/list", json!({})),
        ("_ai.localix/machines/pair", pair),
    ] {
        let (code, ..) = rig.call(conn, method, params).unwrap_err();
        assert_eq!(code, ACCESS_REFUSED, "{method}");
    }
    assert_eq!(rig.asked, [], "the keeper heard nothing");
}

/// "the owner is answered the relay's list and a pairing, the keeper told the machine and code"
#[test]
fn the_owner_lists_and_pairs() {
    let mut rig = Rig::new(Keeper::SignedIn);
    let conn = rig.client(DeviceGrant::owner());
    let list = rig
        .call(conn, "_ai.localix/machines/list", json!({}))
        .unwrap();
    let machine = json!({ "device": OTHER, "name": "studio", "hostname": "studio.local",
                          "version": "0.8.0", "paired": false });
    assert_eq!(list, json!({ "machines": [machine] }));
    let pair = json!({ "device": OTHER, "code": "good" });
    let paired = rig.call(conn, "_ai.localix/machines/pair", pair).unwrap();
    assert_eq!(
        paired,
        json!({ "device": OTHER, "fingerprint": "ABCD-EFGH-IJKL-MNOP" })
    );
    let wanted = AccountAsk::Pair {
        device: other(),
        code: "good".to_owned(),
    };
    assert_eq!(rig.asked, [AccountAsk::Machines, wanted]);
}

/// "signed out is an invalid request; a code that is not one, invalid params; a device id that
/// is not one is refused before the keeper hears it"
#[test]
fn the_keepers_refusals_are_the_contracts_errors() {
    let mut rig = Rig::new(Keeper::Runs);
    let conn = rig.client(DeviceGrant::owner());
    let (code, message, _) = rig
        .call(conn, "_ai.localix/machines/list", json!({}))
        .unwrap_err();
    assert_eq!(
        (code, message.as_str()),
        (-32600, "Invalid request: not signed in")
    );
    let bad = json!({ "device": OTHER, "code": "not-a-code" });
    let (code, ..) = rig
        .call(conn, "_ai.localix/machines/pair", bad)
        .unwrap_err();
    assert_eq!(code, -32602);
    let asked = rig.asked.len();
    let wrong = json!({ "device": "STUDIO", "code": "good" });
    let (code, ..) = rig
        .call(conn, "_ai.localix/machines/pair", wrong)
        .unwrap_err();
    assert_eq!(code, -32602);
    assert_eq!(rig.asked.len(), asked, "the keeper heard nothing of it");
}
