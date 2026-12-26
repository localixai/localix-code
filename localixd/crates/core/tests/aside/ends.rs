//! How an application's own dialog ends, and what ends with its client: deleted, it is told to
//! nobody, however often it is asked; one no client has is deleted as a system session is; there
//! are only so many; and a turn nobody watches is cancelled, the dialog staying (D6).

use localixd_contracts::access::{Capability, Decision, DeviceGrant};
use localixd_contracts::store::ASIDES_MOST;
use localixd_core::Input;
use serde_json::json;

use crate::kit::ended;
use crate::rig::{Got, Rig};
use crate::updates::state;
use crate::{asked, in_the_list, listed, opened, started_again, talked};

const CANCEL: &str = "session/cancel";

fn cancelled(rig: &Rig) -> usize {
    let cancel = (CANCEL, json!({ "sessionId": "h-1" }));
    rig.notified.iter().filter(|said| **said == cancel).count()
}

#[test]
fn made_the_log_says_whose_and_not_what_was_said() {
    let mut rig = Rig::new();
    let who = json!({ "name": "notes", "title": "Notes", "version": "0" });
    let app = rig.client_called(DeviceGrant::local(), &who);
    talked(&mut rig, app, "h-1");
    let line = rig.logs.iter().find(|line| line.event == "session.aside");
    let fields = &line.unwrap().fields;
    let said = [
        ("harness", "fake".to_owned()),
        ("client", "Notes".to_owned()),
    ];
    assert_eq!(fields[..], said);
}

#[test]
fn one_its_harness_does_not_delete_is_there_and_still_in_no_list() {
    let mut rig = Rig::new();
    let app = rig.client_with(DeviceGrant::local());
    let id = talked(&mut rig, app, "h-1");
    let req = rig.request(app, "session/delete", json!({ "sessionId": id }));
    let delete = rig.take("session/delete");
    rig.refuse(&delete, -32603, "the disk is full");
    assert_eq!(Rig::answer_to(&rig.drain(app), req), Err(-32603));
    rig.update("h-1", &state("running"));
    rig.update("h-1", &state("idle"));
    assert_eq!(listed(&rig.drain(app)), 0);
    assert_eq!(in_the_list(&mut rig, app), json!([]));
    let again = opened(&mut rig, app, &id).unwrap();
    assert_eq!(again["_meta"]["ai.localix/kind"], "aside");
}

#[test]
fn deleted_twice_at_once_it_is_told_to_nobody() {
    let mut rig = Rig::new();
    let app = rig.client_with(DeviceGrant::local());
    let id = talked(&mut rig, app, "h-1");
    let away = rig.client_with(crate::phone());
    let both = [(); 2].map(|()| rig.request(app, "session/delete", json!({ "sessionId": id })));
    for _ in both {
        let delete = rig.take("session/delete");
        rig.answer(&delete, json!({}));
    }
    let got = rig.drain(app);
    for req in both {
        assert!(Rig::answer_to(&got, req).is_ok());
    }
    assert_eq!((listed(&got), listed(&rig.drain(away))), (0, 0));
}

#[test]
fn one_whose_client_left_before_it_was_made_is_deleted_there_and_forgotten() {
    let mut rig = Rig::new();
    let app = rig.client_with(DeviceGrant::local());
    asked(&mut rig, app);
    let new = rig.take("session/new");
    rig.close(app);
    rig.answer(&new, json!({ "sessionId": "h-1", "configOptions": [] }));
    let delete = rig.take("session/delete");
    assert_eq!(delete.params, json!({ "sessionId": "h-1" }));
    assert!(rig.core.sessions().is_empty());
    rig.answer(&delete, json!({}));
    assert!(rig.records.is_empty());
}

#[test]
fn one_its_device_may_not_have_by_then_is_deleted_there_and_forgotten() {
    let mut rig = Rig::new();
    let app = rig.client_with(DeviceGrant::local());
    let req = asked(&mut rig, app);
    let new = rig.take("session/new");
    let mut less = DeviceGrant::local();
    less.decisions = (less.decisions).with(Capability::SessionsStart, Decision::Deny);
    rig.feed(Input::Grants(vec![less]));
    rig.answer(&new, json!({ "sessionId": "h-1", "configOptions": [] }));
    assert_eq!(Rig::answer_to(&rig.drain(app), req), Err(-32003));
    let delete = rig.take("session/delete");
    rig.answer(&delete, json!({}));
    assert!(rig.records.is_empty());
}

#[test]
fn past_the_most_there_may_be_another_is_refused_with_why() {
    let mut rig = Rig::new();
    let ids: Vec<String> = (1..ASIDES_MOST).map(|n| format!("s-old-{n}")).collect();
    let ids: Vec<&str> = ids.iter().map(String::as_str).collect();
    started_again(&mut rig, &ids);
    let app = rig.client_with(DeviceGrant::local());
    // One place is left, and two ask for it at once.
    let both = [asked(&mut rig, app), asked(&mut rig, app)];
    for theirs in ["h-1", "h-2"] {
        let new = rig.take("session/new");
        rig.answer(&new, json!({ "sessionId": theirs, "configOptions": [] }));
    }
    let got = rig.drain(app);
    assert!(Rig::answer_to(&got, both[0]).is_ok());
    assert_eq!(Rig::answer_to(&got, both[1]), Err(-32602));
    let over = rig.take("session/delete");
    assert_eq!(over.params, json!({ "sessionId": "h-2" }));
    // And now there is none: the harness is not asked.
    let req = asked(&mut rig, app);
    assert_eq!(Rig::answer_to(&rig.drain(app), req), Err(-32602));
    assert!(!rig.was_asked("session/new"));
    let why = rig.refusals[&req]["reason"].as_str().unwrap();
    assert!(why.contains(&ASIDES_MOST.to_string()), "{why}");
}

#[test]
fn its_turn_is_cancelled_once_the_last_that_watches_is_gone_and_it_stays() {
    let mut rig = Rig::new();
    let (app, other) = (
        rig.client_with(DeviceGrant::local()),
        rig.client_with(DeviceGrant::local()),
    );
    let id = talked(&mut rig, app, "h-1");
    opened(&mut rig, other, &id).unwrap();
    rig.update("h-1", &state("running"));
    let ask = json!({ "sessionId": "h-1", "title": "Run ls",
        "subject": { "type": "tool_call", "toolCall": { "toolCallId": "c", "title": "Run ls" } },
        "options": [{ "optionId": "no", "name": "No", "kind": "reject_once" }] });
    rig.harness_request(9, "session/request_permission", ask);
    rig.close(app);
    assert_eq!(cancelled(&rig), 0, "another client of this machine sees it");
    rig.close(other);
    assert_eq!(cancelled(&rig), 1);
    let answer = rig.harness_answers.values().next().unwrap();
    let no = json!({ "outcome": { "outcome": "cancelled" } });
    assert_eq!(answer.as_ref().unwrap(), &no, "nobody can answer it");
    rig.update("h-1", &state("idle"));
    assert!(!rig.was_asked("session/delete"));
    let app = rig.client_with(DeviceGrant::local());
    assert!(opened(&mut rig, app, &id).is_ok());
}

#[test]
fn a_prompt_nobody_waits_for_any_more_is_not_given_to_its_agent() {
    let mut rig = Rig::new();
    let app = rig.client_with(DeviceGrant::local());
    let id = talked(&mut rig, app, "h-1");
    ended(&mut rig, "fake");
    let prompt = json!({ "sessionId": id, "prompt": [{ "type": "text", "text": "hi" }] });
    rig.request(app, "session/prompt", prompt);
    let resume = rig.take("session/resume");
    rig.close(app);
    rig.answer(&resume, json!({ "configOptions": [] }));
    assert!(!rig.was_asked("session/prompt"));
}

/// A prompt that waits in its queue is not sent with nobody there to see what comes of it.
#[test]
fn its_queue_waits_for_a_client() {
    let mut rig = Rig::new();
    let app = rig.client_with(DeviceGrant::local());
    let id = talked(&mut rig, app, "h-1");
    rig.update("h-1", &state("running"));
    let put = json!({ "sessionId": id, "key": "k", "prompt": [{ "type": "text", "text": "hi" }] });
    rig.request(app, "_ai.localix/queue/put", put);
    rig.close(app);
    rig.update("h-1", &state("idle"));
    assert!(!rig.was_asked("session/prompt"));
    let app = rig.client_with(DeviceGrant::local());
    let again = opened(&mut rig, app, &id).unwrap();
    assert_eq!(again["_meta"]["ai.localix/queue"]["prompts"][0]["key"], "k");
    assert!(!rig.drain(app).iter().any(|got| matches!(got, Got::Ask(..))));
}
