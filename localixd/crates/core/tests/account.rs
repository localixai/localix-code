//! The Localix Account through the whole core (`_ai.localix/auth/*`): any device reads where the
//! sign-in stands, a begin, a cancel and a sign-out ask `account.manage`, the keeper's answers
//! reach the caller as the contract says (its refusals as `-32600`, `-32602` and `-32603`), a
//! daemon with no keeper says so, and every change the keeper reports is told as
//! `_ai.localix/auth/changed` to each client that said `initialize`. The keeper is the test's.
//! The account's machines through the relay (`_ai.localix/machines/*`) are in `account/machines.rs`,
//! its trust log (`_ai.localix/trust/*`) in `account/trust.rs`.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    reason = "test code: a broken expectation is the test's failure"
)]

use std::collections::BTreeMap;

use localixd_contracts::access::{ACCESS_REFUSED, Capability, Decision, Decisions, DeviceGrant};
use localixd_contracts::ext::account::{
    AttemptId, AuthBeginResult, AuthHow, AuthSignOutResult, AuthSnapshot, AuthState,
};
use localixd_contracts::frame::{Inbound, ReqId, ToClient};
use localixd_contracts::time::{Now, Timestamp};
use localixd_contracts::wire::Open;
use localixd_core::{AccountAnswer, AccountAsk, Boot, ClientEvent, ConnId, Core, Effect, Input};
use serde_json::{Value, json};

#[path = "account/machines.rs"]
mod machines;
#[path = "account/pending.rs"]
mod pending;
#[path = "account/remote.rs"]
mod remote;
#[path = "account/trust.rs"]
mod trust;

const CHANGED: &str = "_ai.localix/auth/changed";

/// How the test's keeper answers.
#[derive(Clone, Copy)]
enum Keeper {
    /// As a keeper with nobody signed in.
    Runs,
    /// Already signed in: a begin is refused.
    SignedIn,
    /// A sign-in by code waits for the person: the status holds its address and code.
    Waits,
    /// As `acp --embedded`, which keeps no sign-in.
    None,
}

/// A core, the keeper, what each client was answered and told.
struct Rig {
    core: Core,
    keeper: Keeper,
    asked: Vec<AccountAsk>,
    conns: u64,
    reqs: u64,
    answers: BTreeMap<ReqId, Result<Value, (i32, String, Value)>>,
    notes: BTreeMap<ConnId, Vec<Value>>,
    /// What each client was told of the trust log: the method and its params.
    trust_notes: BTreeMap<ConnId, Vec<(String, Value)>>,
}

fn attempt() -> AttemptId {
    AttemptId::from_bytes([7; 16])
}

impl Rig {
    fn new(keeper: Keeper) -> Self {
        let boot = Boot {
            version: "9.9.9".to_owned(),
            harnesses: Vec::new(),
            default_harness: None,
            harness_idle_ms: localixd_core::harnesses::IDLE_MS,
            seed: 3,
            wall_ms: 1_764_288_000_000,
            access: localixd_core::access::Settings::default(),
            facts: BTreeMap::new(),
            learn_in: None,
            limits: BTreeMap::new(),
            rules: BTreeMap::new(),
            listed: Vec::new(),
        };
        Self {
            core: Core::new(boot),
            keeper,
            asked: Vec::new(),
            conns: 0,
            reqs: 0,
            answers: BTreeMap::new(),
            notes: BTreeMap::new(),
            trust_notes: BTreeMap::new(),
        }
    }

    fn feed(&mut self, input: Input) {
        let effects: Vec<Effect> = self.core.on(Now::from_millis(9), input).collect();
        for effect in effects {
            match effect {
                Effect::Client(_, ToClient::Answer { req, result }) => {
                    let result = result.map(|json| json.value()).map_err(|error| {
                        let data = serde_json::to_value(&error).unwrap()["data"].clone();
                        (i32::from(error.code), error.message, data)
                    });
                    self.answers.insert(req, result);
                }
                Effect::Client(conn, ToClient::Notify { method, params }) if method == CHANGED => {
                    self.notes.entry(conn).or_default().push(params.value());
                }
                Effect::Client(conn, ToClient::Notify { method, params })
                    if method.starts_with("_ai.localix/trust/") =>
                {
                    self.trust_notes
                        .entry(conn)
                        .or_default()
                        .push((method.to_owned(), params.value()));
                }
                Effect::Account(ask, call) => {
                    let answer = self.keep(&call);
                    self.asked.push(call);
                    self.feed(Input::Account(ask, answer));
                }
                Effect::Client(..)
                | Effect::CloseClient(_)
                | Effect::Spawn(_)
                | Effect::Harness(..)
                | Effect::Stop(_)
                | Effect::Store(..)
                | Effect::Git(..)
                | Effect::Watch(_)
                | Effect::Listing(_)
                | Effect::Log(_)
                | Effect::Exit
                | Effect::Read(..)
                | Effect::FollowLog(_)
                | Effect::Devices(..)
                | Effect::Terminal(_)
                | Effect::Computer(_)
                | Effect::Mcp(..) => {}
            }
        }
    }

    /// The keeper's answer to `call`.
    fn keep(&self, call: &AccountAsk) -> AccountAnswer {
        match (self.keeper, call) {
            (Keeper::None, _) => {
                AccountAnswer::Failed("this daemon keeps no sign-in: run localixd serve".into())
            }
            (Keeper::Waits, AccountAsk::Status) => {
                AccountAnswer::Status(Box::new(pending::waiting()))
            }
            (_, AccountAsk::Status) => AccountAnswer::Status(Box::new(AuthSnapshot::signed_out())),
            (Keeper::SignedIn, AccountAsk::Begin(_)) => AccountAnswer::SignedIn,
            (_, AccountAsk::Begin(how)) => AccountAnswer::Begun(Box::new(AuthBeginResult {
                attempt_id: attempt(),
                url: "https://id.localix.ai/device".to_owned(),
                user_code: matches!(how, AuthHow::Code).then(|| "WDJB-MJHT".to_owned()),
                expires_at: Timestamp::try_from("2026-11-28T00:10:00.000Z".to_owned()).unwrap(),
                meta: None,
            })),
            (_, AccountAsk::Cancel(id)) if *id == attempt() => AccountAnswer::Cancelled,
            (_, AccountAsk::Cancel(_)) => AccountAnswer::UnknownAttempt,
            (_, AccountAsk::SignOut) => AccountAnswer::SignedOut(AuthSignOutResult {
                revoked: false,
                message: Some("the server could not be reached".to_owned()),
                meta: None,
            }),
            (Keeper::SignedIn, AccountAsk::Trust(ask)) => trust::keep(ask),
            (keeper, AccountAsk::Machines | AccountAsk::Trust(_)) => machines::keep(keeper, call),
            (_, AccountAsk::Remote(_)) => AccountAnswer::Done,
        }
    }

    fn client(&mut self, grant: DeviceGrant) -> ConnId {
        self.conns += 1;
        let conn = ConnId::new(self.conns);
        self.feed(Input::Client(conn, ClientEvent::Opened(Box::new(grant))));
        let caps = json!({ "_meta": localixd_contracts::meta::advertisement() });
        let hello = json!({ "protocolVersion": 2, "capabilities": caps,
                            "info": { "name": "t", "version": "0" } });
        self.call(conn, "initialize", hello).unwrap();
        conn
    }

    /// Opens a connection that never says `initialize`.
    fn silent(&mut self) -> ConnId {
        self.conns += 1;
        let conn = ConnId::new(self.conns);
        let grant = Box::new(DeviceGrant::owner());
        self.feed(Input::Client(conn, ClientEvent::Opened(grant)));
        conn
    }

    fn call(
        &mut self,
        conn: ConnId,
        method: &str,
        params: Value,
    ) -> Result<Value, (i32, String, Value)> {
        self.reqs += 1;
        let req = ReqId::new(self.reqs);
        let frame = Inbound::Request {
            req,
            method: method.to_owned(),
            params,
        };
        self.feed(Input::from_client(conn, frame));
        self.answers.remove(&req).unwrap()
    }
}

/// A device that may read sessions and nothing else.
fn chat() -> DeviceGrant {
    DeviceGrant {
        decisions: Decisions::all(Decision::Deny).with(Capability::SessionsRead, Decision::Allow),
        ..DeviceGrant::owner()
    }
}

/// "any device may read where the sign-in stands"
#[test]
fn any_device_reads_the_status() {
    let mut rig = Rig::new(Keeper::Runs);
    let conn = rig.client(chat());
    let status = rig
        .call(conn, "_ai.localix/auth/status", json!({}))
        .unwrap();
    assert_eq!(status, json!({ "state": "signedOut" }));
    assert!(matches!(rig.asked.as_slice(), [AccountAsk::Status]));
}

/// "a begin, a cancel and a sign-out need account.manage; the keeper is never asked"
#[test]
fn a_device_without_account_manage_may_not_change_the_sign_in() {
    let mut rig = Rig::new(Keeper::Runs);
    let conn = rig.client(chat());
    let cancel = json!({ "attemptId": attempt() });
    for (method, params) in [
        ("_ai.localix/auth/begin", json!({ "how": "browser" })),
        ("_ai.localix/auth/cancel", cancel),
        ("_ai.localix/auth/signOut", json!({})),
    ] {
        let (code, ..) = rig.call(conn, method, params).unwrap_err();
        assert_eq!(code, ACCESS_REFUSED, "{method}");
    }
    assert_eq!(rig.asked, [], "the keeper heard nothing");
}

/// "the owner's begin answers what the person opens, and the code to type for a sign-in by code"
#[test]
fn the_owner_begins_and_is_answered_the_keepers_attempt() {
    let mut rig = Rig::new(Keeper::Runs);
    let conn = rig.client(DeviceGrant::owner());
    let begun = rig
        .call(conn, "_ai.localix/auth/begin", json!({ "how": "code" }))
        .unwrap();
    assert_eq!(begun["attemptId"], json!(attempt()));
    assert_eq!(begun["userCode"], "WDJB-MJHT");
    assert!(matches!(
        rig.asked.as_slice(),
        [AccountAsk::Begin(AuthHow::Code)]
    ));
    let cancel = json!({ "attemptId": attempt() });
    let cancelled = rig.call(conn, "_ai.localix/auth/cancel", cancel).unwrap();
    assert_eq!(cancelled, json!({}));
    let out = rig
        .call(conn, "_ai.localix/auth/signOut", json!({}))
        .unwrap();
    assert_eq!(
        out,
        json!({ "revoked": false, "message": "the server could not be reached" })
    );
}

/// "a begin while signed in is an invalid request; a cancel of no attempt, invalid params"
#[test]
fn the_keepers_refusals_are_the_contracts_errors() {
    let mut rig = Rig::new(Keeper::SignedIn);
    let conn = rig.client(DeviceGrant::owner());
    let begin = json!({ "how": "browser" });
    let (code, message, data) = rig.call(conn, "_ai.localix/auth/begin", begin).unwrap_err();
    assert_eq!(code, -32600);
    assert_eq!(
        message,
        "Invalid request: already signed in; sign out first"
    );
    assert_eq!(
        data,
        json!({ "reason": "already signed in; sign out first" })
    );
    let other = json!({ "attemptId": AttemptId::from_bytes([1; 16]) });
    let (code, ..) = rig
        .call(conn, "_ai.localix/auth/cancel", other)
        .unwrap_err();
    assert_eq!(code, -32602);
}

/// "a begin of a way the contract does not know is refused before the keeper hears it"
#[test]
fn an_unknown_way_is_invalid_params() {
    let mut rig = Rig::new(Keeper::Runs);
    let conn = rig.client(DeviceGrant::owner());
    let (code, ..) = rig
        .call(
            conn,
            "_ai.localix/auth/begin",
            json!({ "how": "carrier-pigeon" }),
        )
        .unwrap_err();
    assert_eq!(code, -32602);
    assert_eq!(rig.asked, [], "the keeper heard nothing");
}

/// "a daemon that keeps no sign-in says so, and how to get one that does"
#[test]
fn a_daemon_with_no_keeper_says_so() {
    let mut rig = Rig::new(Keeper::None);
    let conn = rig.client(DeviceGrant::owner());
    let (code, message, _) = rig
        .call(conn, "_ai.localix/auth/status", json!({}))
        .unwrap_err();
    assert_eq!(code, -32603);
    assert_eq!(
        message,
        "Internal error: this daemon keeps no sign-in: run localixd serve"
    );
}

/// "every change is told to each client that said initialize, and to no other"
#[test]
fn a_change_is_told_to_every_initialized_client() {
    let mut rig = Rig::new(Keeper::Runs);
    let owner = rig.client(DeviceGrant::owner());
    let phone = rig.client(chat());
    let silent = rig.silent();
    let snapshot = AuthSnapshot {
        state: Open::Known(AuthState::SigningIn),
        ..AuthSnapshot::signed_out()
    };
    rig.feed(Input::AccountChanged(Box::new(snapshot)));
    for conn in [owner, phone] {
        assert_eq!(rig.notes[&conn], vec![json!({ "state": "signingIn" })]);
    }
    assert!(!rig.notes.contains_key(&silent));
}
