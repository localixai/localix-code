//! A harness withdrawing a question of its own (ACP's `$/cancel_request`, from the harness): a
//! form or link tied to a client's request (a sign-in that was cancelled or ended) or a session's
//! question put to its watchers. Each client it was put to is sent `$/cancel_request` for it, the
//! harness's request is answered `-32800`, and a client's late answer goes nowhere. A cancel
//! naming no question of the harness's does nothing. The core in process, the harness played by
//! the test.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    reason = "test code: a broken expectation is the test's failure"
)]

#[path = "sessions/rig.rs"]
#[allow(
    dead_code,
    reason = "shared by several test targets, each using part of it"
)]
mod rig;
#[path = "sessions/seen.rs"]
#[allow(
    dead_code,
    reason = "shared by several test targets, each using part of it"
)]
mod seen;

use localixd_contracts::frame::{AskId, ReqId};
use localixd_core::ConnId;
use rig::{Got, Rig};
use serde_json::{Value, json};

/// What ACP answers a cancelled request with.
const CANCELLED: i32 = -32800;

/// The questions `conn` was put, and those withdrawn from it, in order.
fn questions(rig: &mut Rig, conn: ConnId) -> (Vec<(AskId, Value)>, Vec<AskId>) {
    let got = rig.drain(conn);
    let asked = (got.iter())
        .filter_map(|got| match got {
            Got::Ask(ask, _, params) => Some((*ask, params.clone())),
            Got::Answer(..) | Got::Note(..) | Got::Withdraw(_) => None,
        })
        .collect();
    let withdrawn = (got.iter())
        .filter_map(|got| match got {
            Got::Withdraw(ask) => Some(*ask),
            Got::Answer(..) | Got::Note(..) | Got::Ask(..) => None,
        })
        .collect();
    (asked, withdrawn)
}

/// The harness withdraws its request `req` (as the edge numbers it).
fn withdraw(rig: &mut Rig, req: u64) {
    rig.harness_notify("$/cancel_request", json!({ "requestId": req }));
}

#[test]
fn a_question_the_harness_withdraws_is_withdrawn_from_its_client_and_a_late_answer_is_dropped() {
    let mut rig = Rig::new();
    let me = rig.client_taking(&json!({ "form": {}, "url": {} }));
    let login = rig.request(me, "auth/login", json!({ "methodId": "link" }));
    let asked = rig.take("auth/login");
    let link = json!({ "requestId": asked.ask.get(), "mode": "url", "elicitationId": "e-1", "url": "https://example.com", "message": "Open" });
    rig.harness_request(9, "elicitation/create", link);
    let (put, _) = questions(&mut rig, me);
    let [(question, params)] = put.as_slice() else {
        panic!("not one question: {put:?}");
    };
    assert_eq!(params["requestId"], login.get(), "under the client's id");

    withdraw(&mut rig, 9);
    assert_eq!(questions(&mut rig, me), (vec![], vec![*question]));
    assert_eq!(rig.harness_answers[&ReqId::new(9)], Err(CANCELLED));

    // The client had answered before it heard: its answer reaches nobody.
    rig.answer_ask(me, *question, json!({ "action": "accept" }));
    assert_eq!(rig.harness_answers[&ReqId::new(9)], Err(CANCELLED));
    // A second cancel finds nothing to withdraw.
    withdraw(&mut rig, 9);
    assert_eq!(questions(&mut rig, me), (vec![], vec![]));
}

#[test]
fn a_session_question_the_harness_withdraws_is_withdrawn_from_every_watcher() {
    let mut rig = Rig::new();
    let me = rig.client();
    let id = rig.new_session(me, "h-1");
    let other = rig.client();
    rig.request(
        other,
        "session/resume",
        json!({ "sessionId": id, "cwd": rig::CWD }),
    );
    drop(rig.drain(other));
    let permission = json!({ "sessionId": "h-1", "title": "Run ls?", "options": [{ "optionId": "yes", "name": "Yes", "kind": "allow_once" }] });
    rig.harness_request(11, "session/request_permission", permission);
    let (mine, _) = questions(&mut rig, me);
    let (theirs, _) = questions(&mut rig, other);
    assert_eq!((mine.len(), theirs.len()), (1, 1), "put to both watchers");

    withdraw(&mut rig, 11);
    assert_eq!(questions(&mut rig, me).1, [mine[0].0]);
    assert_eq!(questions(&mut rig, other).1, [theirs[0].0]);
    assert_eq!(rig.harness_answers[&ReqId::new(11)], Err(CANCELLED));
    let answer = json!({ "outcome": { "outcome": "selected", "optionId": "yes" } });
    rig.answer_ask(me, mine[0].0, answer);
    assert_eq!(rig.harness_answers[&ReqId::new(11)], Err(CANCELLED));
}

#[test]
fn a_cancel_naming_no_question_of_the_harness_does_nothing() {
    let mut rig = Rig::new();
    let me = rig.client();
    rig.new_session(me, "h-1");
    let permission = json!({ "sessionId": "h-1", "title": "Run ls?", "options": [{ "optionId": "yes", "name": "Yes", "kind": "allow_once" }] });
    rig.harness_request(12, "session/request_permission", permission);
    let (mine, _) = questions(&mut rig, me);
    withdraw(&mut rig, 99);
    rig.harness_notify("$/cancel_request", json!({ "requestId": "unknown" }));
    assert_eq!(questions(&mut rig, me), (vec![], vec![]));
    assert!(
        !rig.harness_answers.contains_key(&ReqId::new(12)),
        "still waiting"
    );
    let answer = json!({ "outcome": { "outcome": "selected", "optionId": "yes" } });
    rig.answer_ask(me, mine[0].0, answer.clone());
    assert_eq!(rig.harness_answers[&ReqId::new(12)], Ok(answer));
}
