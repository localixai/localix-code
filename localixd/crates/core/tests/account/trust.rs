//! The account's trust log through the whole core (`_ai.localix/trust/*`, `docs/trust.md`):
//! every call asks `devices.manage` (S1) and `reset` the person at this machine alone; each
//! reaches the keeper as one `TrustAsk` with what was given, its answer reaches the caller as the
//! contract says (a refusal `-32600`, words that are not usable `-32602`), and what the keeper
//! reports (`trust/changed`, `trust/request`) is told only to the clients that manage devices.

use localixd_contracts::access::{ACCESS_REFUSED, Capability, Decision, DeviceGrant};
use localixd_contracts::ext::machines::MachineId;
use localixd_contracts::ext::trust::{
    RequestId, TrustDevice, TrustEnrollKeyResult, TrustRequest, TrustRequestNote,
    TrustRequestsResult, TrustSide, TrustStanding, TrustState,
};
use localixd_contracts::ids::DeviceId;
use localixd_contracts::time::Timestamp;
use localixd_contracts::wire::Count;
use localixd_core::{AccountAnswer, AccountAsk, Input, TrustAsk};
use serde_json::json;

use super::{Keeper, Rig, chat};

const THIS: &str = "34750f98bd59fcfc946da45aaabe933b";
const OTHER: &str = "6a3803d5f059902a1c6dafbc9ba47292";
const RID: &str = "AAECAwQFBgcICQoLDA0ODw";

fn id(text: &str) -> MachineId {
    MachineId::try_from(text.to_owned()).unwrap()
}

fn rid() -> RequestId {
    RequestId::try_from(RID.to_owned()).unwrap()
}

/// A log of this machine alone.
fn state() -> TrustState {
    TrustState {
        standing: TrustStanding::Member.into(),
        device: id(THIS),
        log_id: Some("00112233445566778899aabbccddeeff".to_owned()),
        seq: Count::new(0).unwrap(),
        head: Some("7dd75034de97ce5ba3e97c5af39f8e3a2d735af96b2b855693af0429d049cd0c".to_owned()),
        fingerprint: Some("ABCD-EFGH-IJKL-MNOP".to_owned()),
        devices: vec![TrustDevice {
            device: id(THIS),
            name: "studio".to_owned(),
            platform: "macos".to_owned(),
            added: Count::new(0).unwrap(),
            this: true,
        }],
        enroll_keys: Vec::new(),
        joining: None,
        join_retry_at: None,
        problem: None,
        meta: None,
    }
}

/// The test keeper's answer to a trust call: the code `000000` matches no request, a code that
/// is not six digits is not usable, and everything else is done.
pub(super) fn keep(call: &TrustAsk) -> AccountAnswer {
    match call {
        TrustAsk::Approve { code, .. } if code == "000000" => {
            AccountAnswer::Refused("the code matches no request".to_owned())
        }
        TrustAsk::Approve { code, .. } if code.len() != 6 => {
            AccountAnswer::Unusable("a code is six digits".to_owned())
        }
        TrustAsk::Requests => AccountAnswer::Requests(Box::new(TrustRequestsResult {
            requests: vec![TrustRequest {
                rid: rid(),
                device: id(OTHER),
                name: "laptop".to_owned(),
                platform: "linux".to_owned(),
                ready: true,
            }],
            meta: None,
        })),
        TrustAsk::EnrollKey { label, .. } => {
            AccountAnswer::EnrollKey(Box::new(TrustEnrollKeyResult {
                device: id(OTHER),
                key: format!("lxe_{label}"),
                expires_at: Timestamp::try_from("2026-12-11T00:00:00.000Z".to_owned()).unwrap(),
                meta: None,
            }))
        }
        TrustAsk::Deny(_) => AccountAnswer::Done,
        TrustAsk::State
        | TrustAsk::Approve { .. }
        | TrustAsk::Remove(_)
        | TrustAsk::Rename { .. }
        | TrustAsk::Join { .. }
        | TrustAsk::Reset => AccountAnswer::Trust(Box::new(state())),
    }
}

/// Every trust method with params that read, and the ask each is.
fn calls() -> Vec<(&'static str, serde_json::Value, TrustAsk)> {
    vec![
        ("_ai.localix/trust/state", json!({}), TrustAsk::State),
        ("_ai.localix/trust/requests", json!({}), TrustAsk::Requests),
        (
            "_ai.localix/trust/approve",
            json!({ "code": "482913", "rid": RID }),
            TrustAsk::Approve {
                code: "482913".to_owned(),
                rid: Some(rid()),
                grant: None,
            },
        ),
        (
            "_ai.localix/trust/approve",
            json!({ "code": "482913", "grant": { "profile": "work", "folders": ["/code"] } }),
            TrustAsk::Approve {
                code: "482913".to_owned(),
                rid: None,
                grant: Some(Box::new(
                    serde_json::from_value(json!({ "profile": "work", "folders": ["/code"] }))
                        .unwrap(),
                )),
            },
        ),
        (
            "_ai.localix/trust/deny",
            json!({ "rid": RID }),
            TrustAsk::Deny(rid()),
        ),
        (
            "_ai.localix/trust/remove",
            json!({ "device": OTHER }),
            TrustAsk::Remove(id(OTHER)),
        ),
        (
            "_ai.localix/trust/rename",
            json!({ "device": OTHER, "name": "box" }),
            TrustAsk::Rename {
                device: id(OTHER),
                name: "box".to_owned(),
            },
        ),
        (
            "_ai.localix/trust/join",
            json!({ "enrollKey": "lxe_x" }),
            TrustAsk::Join {
                enroll_key: Some("lxe_x".to_owned()),
            },
        ),
        (
            "_ai.localix/trust/enrollKey",
            json!({ "label": "ci", "ttlSeconds": 600 }),
            TrustAsk::EnrollKey {
                label: "ci".to_owned(),
                ttl_seconds: Some(600),
            },
        ),
        ("_ai.localix/trust/reset", json!({}), TrustAsk::Reset),
    ]
}

/// "every trust call but `reset` needs devices.manage; the keeper is never asked" (`reset` is
/// the person at this machine's, whatever its grant says, and no other device's)
#[test]
fn a_device_without_devices_manage_may_not_touch_the_log() {
    let mut rig = Rig::new(Keeper::SignedIn);
    let conn = rig.client(chat());
    let managed = calls()
        .into_iter()
        .filter(|(method, ..)| *method != "_ai.localix/trust/reset");
    for (method, params, _) in managed {
        let (code, ..) = rig.call(conn, method, params).unwrap_err();
        assert_eq!(code, ACCESS_REFUSED, "{method}");
    }
    assert_eq!(rig.asked, [], "the keeper heard nothing");
}

/// "a device that manages devices from afar may do all but forget the log"
#[test]
fn only_the_person_at_this_machine_resets_the_log() {
    let mut rig = Rig::new(Keeper::SignedIn);
    let phone = DeviceGrant {
        device: DeviceId::try_from("phone-3fa2c9d1".to_owned()).unwrap(),
        ..DeviceGrant::owner()
    };
    let conn = rig.client(phone);
    let (code, ..) = rig
        .call(conn, "_ai.localix/trust/reset", json!({}))
        .unwrap_err();
    assert_eq!(code, ACCESS_REFUSED);
    rig.call(conn, "_ai.localix/trust/state", json!({}))
        .unwrap();
    assert_eq!(rig.asked, [AccountAsk::Trust(TrustAsk::State)]);
}

/// "each call reaches the keeper as given, and its answer the caller"
#[test]
fn the_owners_calls_are_the_keepers_asks() {
    let mut rig = Rig::new(Keeper::SignedIn);
    let conn = rig.client(DeviceGrant::owner());
    let mut wanted = Vec::new();
    for (method, params, ask) in calls() {
        let answer = rig.call(conn, method, params).unwrap();
        let expected = match keep(&ask) {
            AccountAnswer::Trust(state) => serde_json::to_value(state).unwrap(),
            AccountAnswer::Requests(requests) => serde_json::to_value(requests).unwrap(),
            AccountAnswer::EnrollKey(key) => serde_json::to_value(key).unwrap(),
            AccountAnswer::Done => json!({}),
            AccountAnswer::Approved(joined) => serde_json::to_value(joined).unwrap(),
            other @ (AccountAnswer::Status(_)
            | AccountAnswer::Begun(_)
            | AccountAnswer::Cancelled
            | AccountAnswer::SignedOut(_)
            | AccountAnswer::SignedIn
            | AccountAnswer::UnknownAttempt
            | AccountAnswer::Machines(_)
            | AccountAnswer::Refused(_)
            | AccountAnswer::Unusable(_)
            | AccountAnswer::Failed(_)) => panic!("{method}: {other:?}"),
        };
        assert_eq!(answer, expected, "{method}");
        wanted.push(AccountAsk::Trust(ask));
    }
    assert_eq!(rig.asked, wanted);
}

/// "a code that matches nothing is an invalid request, one that is not a code invalid params,
/// and a request id or device that is not one is refused before the keeper hears it"
#[test]
fn the_keepers_refusals_are_the_contracts_errors() {
    let mut rig = Rig::new(Keeper::SignedIn);
    let conn = rig.client(DeviceGrant::owner());
    let approve = |code: &str| json!({ "code": code });
    let (code, message, _) = rig
        .call(conn, "_ai.localix/trust/approve", approve("000000"))
        .unwrap_err();
    assert_eq!(
        (code, message.as_str()),
        (-32600, "Invalid request: the code matches no request")
    );
    let (code, ..) = rig
        .call(conn, "_ai.localix/trust/approve", approve("12"))
        .unwrap_err();
    assert_eq!(code, -32602);
    let asked = rig.asked.len();
    for (method, params) in [
        ("_ai.localix/trust/deny", json!({ "rid": "short" })),
        ("_ai.localix/trust/remove", json!({ "device": "STUDIO" })),
        ("_ai.localix/trust/approve", json!({})),
    ] {
        let (code, ..) = rig.call(conn, method, params).unwrap_err();
        assert_eq!(code, -32602, "{method}");
    }
    assert_eq!(rig.asked.len(), asked, "the keeper heard none of them");
}

/// "a changed log and a step of an enrolment are told to the clients that manage devices, and
/// to no other"
#[test]
fn what_the_keeper_reports_reaches_only_the_managers() {
    let mut rig = Rig::new(Keeper::SignedIn);
    let owner = rig.client(DeviceGrant::owner());
    let reader = rig.client(chat());
    let silent = rig.silent();
    let denied = DeviceGrant::owner()
        .decisions
        .with(Capability::DevicesManage, Decision::Deny);
    let other = rig.client(DeviceGrant {
        decisions: denied,
        ..DeviceGrant::owner()
    });
    rig.feed(Input::TrustChanged(Box::new(state())));
    let note = TrustRequestNote {
        rid: rid(),
        side: TrustSide::Approve.into(),
        name: "laptop".to_owned(),
        platform: "linux".to_owned(),
        code: None,
        ended: None,
        meta: None,
    };
    rig.feed(Input::TrustRequest(Box::new(note.clone())));
    let told = rig.trust_notes.remove(&owner).unwrap();
    assert_eq!(
        told,
        [
            (
                "_ai.localix/trust/changed".to_owned(),
                serde_json::to_value(state()).unwrap()
            ),
            (
                "_ai.localix/trust/request".to_owned(),
                serde_json::to_value(note).unwrap()
            ),
        ]
    );
    for conn in [reader, silent, other] {
        assert!(!rig.trust_notes.contains_key(&conn), "{conn:?} was told");
    }
}
