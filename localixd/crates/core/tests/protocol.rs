//! The extension's protocol a connection speaks: the client's own number while the daemon still
//! serves it, so a newer daemon answers an older client in its terms; else the daemon's, from
//! which the client learns which side is behind (`meta::spoken`).

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    reason = "test code: a broken expectation is the test's failure"
)]

use std::collections::BTreeMap;

use localixd_contracts::access::DeviceGrant;
use localixd_contracts::frame::{Inbound, ReqId, ToClient};
use localixd_contracts::meta::{
    LOCALIX_PROTOCOL, OLDEST_CLIENT_PROTOCOL, PROTOCOL, advertisement_of,
};
use localixd_contracts::time::Now;
use localixd_core::{Boot, ClientEvent, ConnId, Core, Effect, Input};
use serde_json::{Value, json};

/// The extension's number in the daemon's answer to a client that said `said`, in both places it
/// is written: the capabilities' advertisement and `ai.localix/daemon`.
fn answered(said: u32) -> (Value, Value) {
    let mut core = Core::new(Boot {
        version: "0.1.0".to_owned(),
        harnesses: Vec::new(),
        default_harness: None,
        harness_idle_ms: localixd_core::harnesses::IDLE_MS,
        seed: 1,
        wall_ms: 1_764_288_000_000,
        access: localixd_core::access::Settings::default(),
        facts: BTreeMap::new(),
        learn_in: None,
        limits: BTreeMap::new(),
        rules: BTreeMap::new(),
        listed: Vec::new(),
        leftover: Vec::new(),
        asides: Vec::new(),
    });
    let conn = ConnId::new(1);
    let opened = Input::Client(conn, ClientEvent::Opened(Box::new(DeviceGrant::owner())));
    let _: Vec<Effect> = core.on(Now::from_millis(1), opened).collect();
    let hello = json!({
        "protocolVersion": 2,
        "capabilities": { "_meta": advertisement_of(said) },
        "info": { "name": "t", "version": "0" },
    });
    let initialize = Inbound::Request {
        req: ReqId::new(1),
        method: "initialize".into(),
        params: hello,
    };
    let answer = core
        .on(Now::from_millis(2), Input::from_client(conn, initialize))
        .find_map(|effect| {
            if let Effect::Client(_, ToClient::Answer { result, .. }) = effect {
                Some(result.unwrap().value())
            } else {
                None
            }
        })
        .unwrap();
    (
        answer["capabilities"]["_meta"][PROTOCOL].clone(),
        answer["_meta"]["ai.localix/daemon"]["protocol"].clone(),
    )
}

#[test]
fn a_client_the_daemon_serves_is_answered_in_its_own_number() {
    for said in OLDEST_CLIENT_PROTOCOL..=LOCALIX_PROTOCOL {
        assert_eq!(
            answered(said),
            (json!(said), json!(said)),
            "client of {said}"
        );
    }
}

#[test]
fn a_client_outside_the_daemon_s_window_is_answered_in_the_daemon_s_number() {
    let ours = (json!(LOCALIX_PROTOCOL), json!(LOCALIX_PROTOCOL));
    assert_eq!(answered(LOCALIX_PROTOCOL + 1), ours, "a newer client");
    assert_eq!(
        answered(OLDEST_CLIENT_PROTOCOL - 1),
        ours,
        "a dropped client"
    );
}
