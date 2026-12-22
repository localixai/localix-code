//! A watcher whose device is narrowed out of a session (its folder or its harness, S1) is sent
//! nothing more of it, though its connection stays and it still may read sessions elsewhere: an
//! update goes to a watcher only while its grant covers the session, not only while it may read
//! sessions at all. A question it may no longer answer is taken back from it, and waits for one
//! who may.

use localixd_contracts::access::{Capability, Decision, DeviceGrant};
use localixd_contracts::frame::{AskId, ReqId};
use localixd_contracts::ids::{DeviceId, HarnessId};
use localixd_core::{ConnId, Input};
use serde_json::{Value, json};

use crate::rig::{CWD, Got, Rig};
use crate::updates::said;

/// The owner watches a session of the harness `fake` in `/work`; the grant becomes `narrowed`;
/// how many updates of the session it is sent after.
fn updates_after(narrowed: DeviceGrant) -> usize {
    let mut rig = Rig::new();
    let conn = rig.client();
    rig.new_session(conn, "t-1");
    rig.update("t-1", &said("m1", "before"));
    assert_eq!(
        Rig::updates(&rig.drain(conn)).len(),
        1,
        "a watcher is sent it"
    );
    rig.feed(Input::Grants(vec![narrowed]));
    rig.drain(conn);
    rig.update("t-1", &said("m2", "after"));
    Rig::updates(&rig.drain(conn)).len()
}

#[test]
fn a_watcher_narrowed_out_of_a_sessions_folder_is_sent_none_of_its_updates() {
    let narrowed = DeviceGrant {
        folders: Some(vec!["/elsewhere".to_owned()]),
        ..DeviceGrant::owner()
    };
    assert_eq!(updates_after(narrowed), 0);
}

#[test]
fn a_watcher_narrowed_out_of_a_sessions_harness_is_sent_none_of_its_updates() {
    let narrowed = DeviceGrant {
        harnesses: Some(vec![HarnessId::try_from("other".to_owned()).unwrap()]),
        ..DeviceGrant::owner()
    };
    assert_eq!(updates_after(narrowed), 0);
}

#[test]
fn a_watcher_still_granted_the_session_is_sent_its_updates() {
    let kept = DeviceGrant {
        folders: Some(vec!["/work".to_owned()]),
        ..DeviceGrant::owner()
    };
    assert_eq!(updates_after(kept), 1);
}

/// The owner's grant with `capability` denied.
fn without(capability: Capability) -> DeviceGrant {
    let mut grant = DeviceGrant::owner();
    grant.decisions = grant.decisions.with(capability, Decision::Deny);
    grant
}

/// The harness asks a permission in its session `h`, as its request `req`.
pub(crate) fn asks_permission(rig: &mut Rig, h: &str, req: u64) {
    let question = json!({ "sessionId": h, "title": "Run ls?",
        "options": [{ "optionId": "yes", "name": "Yes", "kind": "allow_once" }] });
    rig.harness_request(req, "session/request_permission", question);
}

/// The questions put to `conn` and those taken back from it since it was last looked at.
pub(crate) fn questions(rig: &mut Rig, conn: ConnId) -> (Vec<AskId>, Vec<AskId>) {
    let (mut put, mut taken) = (Vec::new(), Vec::new());
    for got in rig.drain(conn) {
        match got {
            Got::Ask(ask, ..) => put.push(ask),
            Got::Withdraw(ask) => taken.push(ask),
            Got::Answer(..) | Got::Note(..) => {}
        }
    }
    (put, taken)
}

fn yes() -> Value {
    json!({ "outcome": { "outcome": "selected", "optionId": "yes" } })
}

#[test]
fn a_question_is_taken_back_from_a_watcher_that_may_answer_no_more_and_waits_for_one_who_may() {
    let mut rig = Rig::new();
    let conn = rig.client();
    let id = rig.new_session(conn, "t-1");
    rig.drain(conn);
    asks_permission(&mut rig, "t-1", 7);
    let (put, _) = questions(&mut rig, conn);
    let [ask] = put[..] else {
        panic!("not one question: {put:?}")
    };
    rig.feed(Input::Grants(vec![without(Capability::SessionsApprove)]));
    let taken = questions(&mut rig, conn);
    rig.answer_ask(conn, ask, yes());
    assert_eq!(rig.harness_answers.get(&ReqId::new(7)), None);
    assert_eq!(taken, (vec![], vec![ask]));
    // It watches on, and the question is another device's to answer.
    rig.update("t-1", &said("m1", "still"));
    assert_eq!(Rig::updates(&rig.drain(conn)).len(), 1);
    let other = rig.client_with(DeviceGrant {
        device: DeviceId::try_from("web-3fa2c9d1".to_owned()).unwrap(),
        ..DeviceGrant::owner()
    });
    let open = json!({ "sessionId": id, "cwd": CWD, "mcpServers": [] });
    rig.request(other, "session/resume", open);
    let (put, _) = questions(&mut rig, other);
    let [ask] = put[..] else {
        panic!("not one question: {put:?}")
    };
    rig.answer_ask(other, ask, yes());
    assert_eq!(rig.harness_answers.get(&ReqId::new(7)), Some(&Ok(yes())));
}

#[test]
fn a_question_stays_with_a_watcher_whose_new_grant_still_lets_it_answer() {
    let mut rig = Rig::new();
    let conn = rig.client();
    rig.new_session(conn, "t-1");
    rig.drain(conn);
    asks_permission(&mut rig, "t-1", 7);
    let (put, _) = questions(&mut rig, conn);
    rig.feed(Input::Grants(vec![without(Capability::SessionsDelete)]));
    assert_eq!(questions(&mut rig, conn), (vec![], vec![]));
    rig.answer_ask(conn, put[0], yes());
    assert_eq!(rig.harness_answers.get(&ReqId::new(7)), Some(&Ok(yes())));
}

#[test]
fn a_sign_in_s_question_is_cancelled_when_its_client_may_sign_in_no_more() {
    let mut rig = Rig::new();
    let conn = rig.client_taking(&json!({ "form": {}, "url": {} }));
    rig.request(conn, "auth/login", json!({ "methodId": "link" }));
    let asked = rig.take("auth/login");
    let link = json!({ "requestId": asked.ask.get(), "mode": "url", "elicitationId": "e-1",
        "url": "https://example.com", "message": "Open" });
    rig.harness_request(9, "elicitation/create", link);
    let (put, _) = questions(&mut rig, conn);
    assert_eq!(put.len(), 1);
    rig.feed(Input::Grants(vec![without(Capability::AgentsLogin)]));
    assert_eq!(questions(&mut rig, conn), (vec![], put.clone()));
    let cancelled = Ok(json!({ "action": "cancel" }));
    assert_eq!(rig.harness_answers.get(&ReqId::new(9)), Some(&cancelled));
    rig.answer_ask(conn, put[0], json!({ "action": "accept" }));
    assert_eq!(rig.harness_answers.get(&ReqId::new(9)), Some(&cancelled));
}
