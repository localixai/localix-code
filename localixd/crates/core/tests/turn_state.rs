//! Where a turn stands (`ai.localix/turn`, LXD-045): a turn the daemon runs carries its id, who
//! says where it stands (its harness, or the daemon when it failed it) and that this is
//! authoritative; it waits on a permission or on what the harness says it waits for; it is
//! unknown when the harness says it lost sight of its work; it ends with why. And a client that
//! was away through two turns is given the end of each by `sessions/since`, though the list's
//! changes give only the last state. The core in process, the harness answered by the test.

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

use localixd_core::ConnId;
use rig::{Got, Rig};
use serde_json::{Value, json};

fn state(rig: &mut Rig, state: &str, stop: Option<&str>) {
    let mut update = json!({ "sessionUpdate": "state_update", "state": state });
    if let Some(stop) = stop {
        update["stopReason"] = json!(stop);
    }
    rig.update("h-1", &update);
}

/// Each `ai.localix/turn` the list told `conn`, in order, with the cursor it came with.
fn turns(rig: &mut Rig, conn: ConnId) -> Vec<(Value, Value)> {
    rig.drain(conn)
        .into_iter()
        .filter_map(|got| match got {
            Got::Note("_ai.localix/sessions/changed", changed) => Some((
                changed["session"]["_meta"]["ai.localix/turn"].clone(),
                changed["cursor"].clone(),
            )),
            Got::Answer(..) | Got::Note(..) | Got::Ask(..) | Got::Withdraw(_) => None,
        })
        .collect()
}

fn last(rig: &mut Rig, conn: ConnId) -> Value {
    turns(rig, conn).pop().map_or(Value::Null, |(turn, _)| turn)
}

#[test]
fn a_turn_says_its_id_source_waiting_and_why_it_ended() {
    let mut rig = Rig::new();
    let me = rig.client();
    rig.new_session(me, "h-1");
    state(&mut rig, "running", None);
    let running = last(&mut rig, me);
    assert_eq!(running["state"], "running", "{running}");
    assert_eq!(running["source"], "harness");
    assert_eq!(running["confidence"], "authoritative");
    let turn = running["turnId"].clone();
    assert!(turn.as_str().unwrap().starts_with("t-"), "{running}");

    state(&mut rig, "requires_action", None);
    let waiting = last(&mut rig, me);
    assert_eq!(
        (waiting["state"].clone(), waiting["waitingFor"].clone()),
        (json!("waiting"), json!("other"))
    );
    assert_eq!(waiting["turnId"], turn, "the same turn");
    state(&mut rig, "running", None);
    let permission = json!({ "sessionId": "h-1", "title": "Run ls?", "options": [{ "optionId": "yes", "name": "Yes", "kind": "allow_once" }] });
    rig.harness_request(11, "session/request_permission", permission);
    let got = rig.drain(me);
    let ask = got.iter().find_map(|got| match got {
        Got::Ask(ask, _, _) => Some(*ask),
        Got::Answer(..) | Got::Note(..) | Got::Withdraw(_) => None,
    });
    let told = got.iter().rev().find_map(|got| match got {
        Got::Note("_ai.localix/sessions/changed", changed) => {
            Some(changed["session"]["_meta"]["ai.localix/turn"].clone())
        }
        Got::Answer(..) | Got::Note(..) | Got::Ask(..) | Got::Withdraw(_) => None,
    });
    assert_eq!(told.unwrap()["waitingFor"], "permission");

    state(&mut rig, "unknown", None);
    let unchanged = turns(&mut rig, me);
    assert!(
        unchanged.is_empty(),
        "a permission open still waits, nothing to tell: {unchanged:?}"
    );
    rig.answer_ask(
        me,
        ask.unwrap(),
        json!({ "outcome": { "outcome": "selected", "optionId": "yes" } }),
    );
    state(&mut rig, "idle", Some("refusal"));
    let ended = last(&mut rig, me);
    assert_eq!(ended["state"], "idle", "{ended}");
    assert_eq!(ended["stopReason"], "refusal");
    assert_eq!(ended["turnId"], turn, "it names the turn that ended");
    assert!(ended.get("waitingFor").is_none(), "{ended}");
}

#[test]
fn a_harness_that_loses_sight_of_its_work_is_unknown_not_idle() {
    let mut rig = Rig::new();
    let me = rig.client();
    rig.new_session(me, "h-1");
    state(&mut rig, "running", None);
    state(&mut rig, "unknown", None);
    let unknown = last(&mut rig, me);
    assert_eq!(unknown["state"], "unknown", "{unknown}");
    assert!(
        unknown.get("stopReason").is_none(),
        "unknown is no end: {unknown}"
    );
    state(&mut rig, "running", None);
    assert_eq!(last(&mut rig, me)["state"], "running");
}

#[test]
fn a_client_away_through_two_turns_is_given_the_end_of_each() {
    let mut rig = Rig::new();
    let me = rig.client();
    rig.new_session(me, "h-1");
    state(&mut rig, "running", None);
    let (_, cursor) = turns(&mut rig, me).pop().unwrap();
    state(&mut rig, "idle", Some("end_turn"));
    state(&mut rig, "running", None);
    state(&mut rig, "idle", Some("cancelled"));
    let seen = turns(&mut rig, me);
    let ids: Vec<Value> = seen
        .iter()
        .map(|(turn, _)| turn["turnId"].clone())
        .collect();
    let (first, second) = (ids[0].clone(), ids.last().unwrap().clone());
    assert_ne!(first, second, "two turns, two ids");

    let req = rig.request(
        me,
        "_ai.localix/sessions/since",
        json!({ "cursor": cursor }),
    );
    let got = rig.drain(me);
    let since = Rig::answer_to(&got, req).unwrap();
    assert_eq!(
        since["changes"].as_array().unwrap().len(),
        1,
        "the last state of the session: {since}"
    );
    let ended: Vec<(Value, Value)> = since["ended"]
        .as_array()
        .unwrap()
        .iter()
        .map(|end| (end["turnId"].clone(), end["stopReason"].clone()))
        .collect();
    assert_eq!(
        ended,
        vec![(first, json!("end_turn")), (second, json!("cancelled"))],
        "{since}"
    );
    assert!(
        since["ended"]
            .as_array()
            .unwrap()
            .iter()
            .all(|end| end["confidence"] == "authoritative")
    );
}
