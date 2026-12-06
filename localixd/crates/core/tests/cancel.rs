//! A client cancelling one of its own calls the daemon passed through to a harness (ACP's
//! `$/cancel_request`), first of all a sign-in waiting on a browser: the harness is sent
//! `$/cancel_request` for the daemon's request, the client is answered `-32800` at once, and the
//! harness's later answer goes nowhere. A cancel naming another connection's call, or one already
//! answered, does nothing; a client that leaves mid sign-in cancels it at the harness too. The
//! core in process, the harness played by the test.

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

use localixd_contracts::frame::{Inbound, ReqId};
use localixd_core::{ConnId, Input};
use rig::{Asked, Got, Rig};
use serde_json::json;

/// What ACP answers a cancelled request with.
const CANCELLED: i32 = -32800;

/// `conn` sends `$/cancel_request` naming its request `req` (as the edge numbers it).
fn cancel(rig: &mut Rig, conn: ConnId, req: ReqId) {
    let params = json!({ "requestId": req.get() });
    let method = "$/cancel_request".to_owned();
    rig.feed(Input::from_client(
        conn,
        Inbound::Notification { method, params },
    ));
}

/// The core's numbers for the requests withdrawn from the harness (`$/cancel_request`), in order.
fn withdrawn(rig: &Rig) -> Vec<u64> {
    (rig.notified.iter())
        .filter(|(method, _)| *method == "$/cancel_request")
        .filter_map(|(_, params)| params["requestId"].as_u64())
        .collect()
}

/// A client's `auth/login` by a browser, passed to the harness: its number and the harness's
/// request.
fn login(rig: &mut Rig, conn: ConnId) -> (ReqId, Asked) {
    let req = rig.request(conn, "auth/login", json!({ "methodId": "browser" }));
    let asked = rig.take("auth/login");
    assert!(rig.drain(conn).is_empty(), "nothing answered yet");
    (req, asked)
}

#[test]
fn a_client_cancelling_its_sign_in_cancels_it_at_the_harness_and_is_answered_32800() {
    let mut rig = Rig::new();
    let me = rig.client();
    let (req, asked) = login(&mut rig, me);
    cancel(&mut rig, me, req);
    assert_eq!(rig.drain(me), [Got::Answer(req, Err(CANCELLED))]);
    assert_eq!(withdrawn(&rig), [asked.ask.get()]);
    // A second cancel of the same call finds nothing to cancel.
    cancel(&mut rig, me, req);
    assert!(
        rig.drain(me).is_empty(),
        "a cancel of a call answered already is not answered"
    );
    assert_eq!(withdrawn(&rig).len(), 1);
}

#[test]
fn the_harness_answer_after_a_cancel_is_dropped() {
    let mut rig = Rig::new();
    let me = rig.client();
    let (req, asked) = login(&mut rig, me);
    cancel(&mut rig, me, req);
    assert_eq!(rig.drain(me), [Got::Answer(req, Err(CANCELLED))]);
    rig.answer(&asked, json!({}));
    rig.refuse(&asked, CANCELLED, "Request cancelled");
    assert!(rig.drain(me).is_empty(), "the client was answered once");
}

#[test]
fn a_cancel_of_another_connections_request_does_nothing() {
    let mut rig = Rig::new();
    let me = rig.client();
    let other = rig.client();
    let (req, asked) = login(&mut rig, me);
    cancel(&mut rig, other, req);
    cancel(&mut rig, me, ReqId::new(req.get() + 100));
    assert!(
        rig.drain(me).is_empty(),
        "the call is not the other connection's to cancel"
    );
    assert!(
        rig.drain(other).is_empty(),
        "the other connection is told nothing"
    );
    assert!(withdrawn(&rig).is_empty(), "nothing is withdrawn");
    rig.answer(&asked, json!({}));
    assert_eq!(rig.drain(me), [Got::Answer(req, Ok(json!({})))]);
}

#[test]
fn a_client_that_leaves_mid_sign_in_cancels_it_at_the_harness() {
    let mut rig = Rig::new();
    let me = rig.client();
    let stays = rig.client();
    let (_, gone) = login(&mut rig, me);
    let (kept, asked) = login(&mut rig, stays);
    rig.close(me);
    assert_eq!(withdrawn(&rig), [gone.ask.get()]);
    rig.answer(&asked, json!({}));
    assert_eq!(rig.drain(stays), [Got::Answer(kept, Ok(json!({})))]);
}

#[test]
fn a_cancel_of_a_sessions_call_passed_through_does_nothing() {
    let mut rig = Rig::new();
    let me = rig.client();
    let id = rig.new_session(me, "h-1");
    let req = rig.request(
        me,
        "tool_call/cancel",
        json!({ "sessionId": id, "toolCallId": "c" }),
    );
    let asked = rig.take("tool_call/cancel");
    // A session's call passed through is the sessions' to finish: a cancel does not end it.
    cancel(&mut rig, me, req);
    assert!(
        rig.drain(me).is_empty(),
        "a session's call is the sessions' to finish"
    );
    assert!(withdrawn(&rig).is_empty(), "nothing is withdrawn");
    rig.answer(&asked, json!({}));
    assert_eq!(rig.drain(me), [Got::Answer(req, Ok(json!({})))]);
}
