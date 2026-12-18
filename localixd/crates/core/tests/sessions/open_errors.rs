//! Errors, close races, and bounded wait times while opening a session (`session/resume` /
//! `session/load`, LXD-047, D3, S6, E5): a harness error reaches every caller, a `session/close`
//! sent mid-open never drops an in-flight load answer, a silent harness times out after `OPEN_MS`
//! and unblocks the next caller, and active replay updates keep extending that deadline.

use localixd_core::sessions::OPEN_MS;
use serde_json::json;

use crate::rig::{NO_ANSWER, Rig};
use crate::updates::{said, state};

/// A kept session (one that had a turn) in the store after a daemon restart (not live yet).
fn cold_session() -> (Rig, localixd_core::ConnId, String) {
    let mut rig = Rig::new();
    let one = rig.client();
    let id = rig.new_session(one, "h-1");
    rig.update("h-1", &state("running"));
    rig.update("h-1", &state("idle"));
    let mut rig = rig.restarted();
    let me = rig.client();
    (rig, me, id)
}

#[test]
fn a_harness_error_on_open_reaches_the_caller_and_clears_state() {
    let (mut rig, me, id) = cold_session();
    let req = crate::resume(&mut rig, me, &id, json!({ "type": "start" }));
    let asked = rig.take("session/resume");
    rig.refuse(&asked, -32002, "Session not found");
    let got = rig.drain(me);
    assert_eq!(Rig::answer_to(&got, req), Err(-32002));
    assert_eq!(rig.refusals.get(&req), Some(&json!({ "sessionId": id })));
    // Clearing the failed opening lets the next open ask the harness again.
    let again = crate::resume(&mut rig, me, &id, json!({ "type": "start" }));
    let asked = rig.take("session/resume");
    rig.answer(&asked, json!({ "configOptions": [] }));
    assert!(Rig::answer_to(&rig.drain(me), again).is_ok());
}

#[test]
fn a_close_during_open_never_drops_the_load_answer() {
    let (mut rig, one, id) = cold_session();
    let two = rig.client();
    let open = crate::resume(&mut rig, one, &id, json!({ "type": "start" }));
    let asked = rig.take("session/resume");
    // Another caller closes the session while the first open is still waiting on the harness.
    let close = rig.request(two, "session/close", json!({ "sessionId": id }));
    assert_eq!(Rig::answer_to(&rig.drain(two), close), Ok(json!({})));
    // The harness's error still reaches the waiting opener.
    rig.refuse(&asked, -32002, "Session not found");
    assert_eq!(Rig::answer_to(&rig.drain(one), open), Err(-32002));
}

#[test]
fn a_caller_that_closes_its_own_in_flight_open_still_gets_answered_and_does_not_watch() {
    let (mut rig, me, id) = cold_session();
    let open = crate::resume(&mut rig, me, &id, json!({ "type": "start" }));
    let asked = rig.take("session/resume");
    let close = rig.request(me, "session/close", json!({ "sessionId": id }));
    assert_eq!(Rig::answer_to(&rig.drain(me), close), Ok(json!({})));
    rig.answer(&asked, json!({ "configOptions": [] }));
    assert!(Rig::answer_to(&rig.drain(me), open).is_ok());
    assert!(
        rig.core
            .sessions()
            .watchers(&localixd_contracts::ids::SessionId::new(id))
            .is_empty(),
        "a caller that closed while opening must not stay attached"
    );
}

#[test]
fn a_stuck_open_times_out_and_unblocks_the_next_caller() {
    let (mut rig, one, id) = cold_session();
    let two = rig.client();
    let first = crate::resume(&mut rig, one, &id, json!({ "type": "start" }));
    let second = crate::resume(&mut rig, two, &id, json!({ "type": "start" }));
    let asked = rig.take("session/resume");

    rig.tick(OPEN_MS - 1);
    assert_eq!(Rig::answer_to(&rig.drain(one), first), Err(NO_ANSWER));
    assert_eq!(Rig::answer_to(&rig.drain(two), second), Err(NO_ANSWER));

    rig.tick(1);
    assert_eq!(Rig::answer_to(&rig.drain(one), first), Err(-32603));
    assert!(
        rig.notified
            .iter()
            .any(|(method, params)| *method == "$/cancel_request"
                && params["requestId"] == asked.ask.get()),
        "the stuck open must be withdrawn at the harness: {:?}",
        rig.notified
    );
    // Timing out `first` immediately pumps `second` to the harness.
    let next = rig.take("session/resume");
    rig.answer(&next, json!({ "configOptions": [] }));
    assert!(Rig::answer_to(&rig.drain(two), second).is_ok());
}

#[test]
fn an_active_replay_extends_the_open_deadline() {
    let (mut rig, me, id) = cold_session();
    let open = crate::resume(&mut rig, me, &id, json!({ "type": "start" }));
    let asked = rig.take("session/resume");

    rig.tick(OPEN_MS - 1_000);
    rig.update("h-1", &said("a1", "chunk-1"));
    rig.tick(OPEN_MS - 1_000);
    assert_eq!(
        Rig::answer_to(&rig.drain(me), open),
        Err(NO_ANSWER),
        "replay progress must push the deadline forward"
    );

    rig.update("h-1", &json!({ "sessionUpdate": "replay_complete" }));
    rig.answer(&asked, json!({ "configOptions": [] }));
    let got = rig.drain(me);
    assert!(Rig::answer_to(&got, open).is_ok());
}
