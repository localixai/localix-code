//! Turns as a client sees them: a prompt sent again with its key, text chunks merged into one
//! message, a question to every watcher, the last watcher closing an idle session, a cold open's
//! replay. The core in process, the harness answered by the test.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    clippy::too_many_lines,
    reason = "test code: a broken expectation is the test's failure"
)]

#[path = "sessions/rig.rs"]
#[allow(
    dead_code,
    reason = "shared by two test targets, each using part of it"
)]
mod rig;
#[path = "sessions/seen.rs"]
#[allow(
    dead_code,
    reason = "shared by several test targets, each using part of it"
)]
mod seen;
#[path = "sessions/updates.rs"]
#[allow(
    dead_code,
    reason = "shared by two test targets, each using part of it"
)]
mod updates;

use rig::{Got, Rig};
use serde_json::{Value, json};
use updates::{chunk, person, said, text};

/// A session opened by a second client from its cursor after the first client's updates.
fn resume(
    rig: &mut Rig,
    conn: localixd_core::ConnId,
    id: &str,
    from: Value,
) -> localixd_contracts::frame::ReqId {
    let mut params = json!({ "sessionId": id, "cwd": rig::CWD, "mcpServers": [] });
    if !from.is_null() {
        params["replayFrom"] = from;
    }
    rig.request(conn, "session/resume", params)
}

#[test]
fn a_prompt_sent_again_with_its_key_is_answered_as_the_first_and_its_message_said_once_keyed() {
    let mut rig = Rig::new();
    let one = rig.client();
    let id = rig.new_session(one, "h-1");
    let prompt = json!({ "sessionId": id, "prompt": [{ "type": "text", "text": "hi" }], "idempotencyKey": "k-1" });
    let first = rig.request(one, "session/prompt", prompt.clone());
    let again = rig.request(one, "session/prompt", prompt.clone());
    let asked = rig.take("session/prompt");
    assert_eq!(asked.params["sessionId"], "h-1");
    assert!(!rig.was_asked("session/prompt"), "put once");
    rig.answer(&asked, json!({ "messageId": "m-1" }));
    let got = rig.drain(one);
    assert_eq!(
        Rig::answer_to(&got, first),
        Ok(json!({ "messageId": "m-1" }))
    );
    assert_eq!(
        Rig::answer_to(&got, again),
        Ok(json!({ "messageId": "m-1" }))
    );
    // The harness had not said it: the daemon does, keyed; what the harness says later is dropped.
    let echoes: Vec<Value> = Rig::updates(&got)
        .into_iter()
        .filter(|note| note["update"]["sessionUpdate"] == "user_message")
        .collect();
    assert_eq!(echoes.len(), 1);
    assert_eq!(
        echoes[0]["update"]["_meta"]["ai.localix/prompt"],
        json!({ "idempotencyKey": "k-1" })
    );
    rig.update("h-1", &person("m-1", "hi"));
    assert_eq!(Rig::updates(&rig.drain(one)), Vec::<Value>::new());
    let later = rig.request(one, "session/prompt", prompt);
    assert_eq!(
        Rig::answer_to(&rig.drain(one), later),
        Ok(json!({ "messageId": "m-1" }))
    );
}

/// The first word of an answer is seen as it is said; what follows it within the merge moment goes
/// as one update then.
#[test]
fn text_goes_at_once_and_what_follows_too_soon_as_one_after_the_merge_moment() {
    let mut rig = Rig::new();
    let one = rig.client();
    rig.new_session(one, "h-1");
    let said =
        |rig: &mut Rig| -> Vec<String> { Rig::updates(&rig.drain(one)).iter().map(text).collect() };
    rig.update("h-1", &chunk("a", "Hel"));
    assert_eq!(said(&mut rig), ["Hel"]);
    assert_eq!(rig.core.next_due(), None, "nothing waits");
    rig.update("h-1", &chunk("a", "lo "));
    rig.update("h-1", &chunk("a", "you"));
    assert_eq!(said(&mut rig), Vec::<String>::new());
    assert_eq!(
        rig.core
            .next_due()
            .map(localixd_contracts::time::Now::as_millis),
        Some(12)
    );
    rig.tick(12);
    assert_eq!(said(&mut rig), ["lo you"]);
    assert_eq!(rig.core.next_due(), None, "no timer once nothing waits");
}

#[test]
fn a_question_goes_to_every_watcher_and_the_first_answer_wins_the_rest_withdrawn() {
    let mut rig = Rig::new();
    let (one, two) = (rig.client(), rig.client());
    let id = rig.new_session(one, "h-1");
    resume(&mut rig, two, &id, Value::Null);
    rig.drain(two);
    rig.harness_request(9, "session/request_permission", json!({ "sessionId": "h-1", "title": "Run ls?", "options": [{ "optionId": "yes", "name": "Yes", "kind": "allow_once" }] }));
    let ask_of = |got: &[Got]| {
        got.iter()
            .find_map(|got| {
                if let Got::Ask(ask, _, params) = got {
                    return Some((*ask, params.clone()));
                }
                None
            })
            .unwrap()
    };
    let (first, params) = ask_of(&rig.drain(one));
    assert_eq!(params["sessionId"], id);
    let (second, _) = ask_of(&rig.drain(two));
    rig.answer_ask(
        one,
        first,
        json!({ "outcome": { "outcome": "selected", "optionId": "yes" } }),
    );
    assert_eq!(rig.drain(two).first(), Some(&Got::Withdraw(second)));
}

#[test]
fn the_last_watcher_closing_an_idle_session_closes_it_in_its_harness_unless_its_files_are_followed()
{
    let mut rig = Rig::new();
    let one = rig.client();
    let id = rig.new_session(one, "h-1");
    let req = rig.request(one, "session/close", json!({ "sessionId": id }));
    let asked = rig.take("session/close");
    assert_eq!(asked.params, json!({ "sessionId": "h-1" }));
    rig.answer(&asked, json!({}));
    assert_eq!(Rig::answer_to(&rig.drain(one), req), Ok(json!({})));
    assert!(rig.core.sessions().is_empty());
    // Closed, it is unknown to that client until it resumes it.
    let prompt = rig.request(
        one,
        "session/prompt",
        json!({ "sessionId": id, "prompt": [{ "type": "text", "text": "x" }] }),
    );
    let refused = Rig::answer_to(&rig.drain(one), prompt);
    assert!(
        refused.is_err() && refused != Err(rig::NO_ANSWER),
        "{refused:?}"
    );
}

#[test]
fn a_cold_open_replays_to_the_client_and_history_trailing_the_replay_goes_to_it_alone() {
    let mut rig = Rig::new();
    let one = rig.client();
    let id = rig.new_session(one, "h-1");
    let req = rig.request(one, "session/close", json!({ "sessionId": id }));
    let asked = rig.take("session/close");
    rig.answer(&asked, json!({}));
    rig.drain(one);
    let _ = req;
    let (two, three) = (rig.client(), rig.client());
    resume(&mut rig, two, &id, json!({ "type": "start" }));
    let replay = rig.take("session/resume");
    rig.update("h-1", &person("u", "old"));
    rig.update("h-1", &json!({ "sessionUpdate": "replay_complete" }));
    rig.answer(&replay, json!({}));
    resume(&mut rig, three, &id, Value::Null);
    rig.drain(three);
    rig.update("h-1", &said("a", "late history"));
    let (mine, theirs) = (
        Rig::updates(&rig.drain(two)),
        Rig::updates(&rig.drain(three)),
    );
    assert_eq!(
        mine.iter().map(text).collect::<Vec<_>>(),
        ["old", "", "late history"]
    );
    assert!(theirs.is_empty(), "{theirs:?}");
}

#[test]
fn a_question_asked_after_its_client_left_waits_and_the_next_to_open_answers_it_once() {
    let mut rig = Rig::new();
    let one = rig.client();
    let id = rig.new_session(one, "h-1");
    rig.update(
        "h-1",
        &json!({ "sessionUpdate": "state_update", "state": "running" }),
    );
    // The client that started the turn goes away (a laptop closed): the turn goes on (D6).
    rig.close(one);
    rig.harness_request(9, "session/request_permission", json!({ "sessionId": "h-1", "title": "Run ls?", "options": [{ "optionId": "yes", "name": "Yes", "kind": "allow_once" }] }));
    assert!(
        !rig.harness_answers
            .contains_key(&localixd_contracts::frame::ReqId::new(9)),
        "the question waits: nobody watches, nobody answered it"
    );
    // Another client opens the session later (another machine): the open question is put to it.
    let two = rig.client();
    resume(&mut rig, two, &id, Value::Null);
    let asked: Vec<_> = (rig.drain(two).into_iter())
        .filter_map(|got| match got {
            Got::Ask(ask, method, params) => Some((ask, method, params)),
            Got::Answer(..) | Got::Note(..) | Got::Withdraw(_) => None,
        })
        .collect();
    assert_eq!(asked.len(), 1, "the waiting question, once: {asked:?}");
    let (ask, method, params) = asked[0].clone();
    assert_eq!(
        (method, params["sessionId"].clone()),
        ("session/request_permission", json!(id))
    );
    let chosen = json!({ "outcome": { "outcome": "selected", "optionId": "yes" } });
    rig.answer_ask(two, ask, chosen.clone());
    rig.answer_ask(two, ask, json!({ "outcome": { "outcome": "cancelled" } }));
    assert_eq!(
        rig.harness_answers
            .get(&localixd_contracts::frame::ReqId::new(9)),
        Some(&Ok(chosen)),
        "answered once, by the first answer"
    );
}

#[test]
fn duplicate_prompt_waiters_are_settled_when_lookup_or_reopen_fails() {
    let mut rig = Rig::new();
    let one = rig.client();
    // 1. Unknown session: fails in `found` (StoreCall::Get returns None).
    rig.store_held = Some(Vec::new());
    let prompt = json!({
        "sessionId": "s-missing",
        "prompt": [{ "type": "text", "text": "hi" }],
        "idempotencyKey": "k-miss"
    });
    let first = rig.request(one, "session/prompt", prompt.clone());
    let dup = rig.request(one, "session/prompt", prompt);
    rig.release_store();
    let got = rig.drain(one);
    assert_eq!(Rig::answer_to(&got, first), Err(-32002));
    assert_eq!(Rig::answer_to(&got, dup), Err(-32002));

    // 2. Cold session whose `session/resume` fails: fails in `not_opened`.
    let id = rig.new_session(one, "h-1");
    let prompt_keep = json!({ "sessionId": id, "prompt": [{ "type": "text", "text": "keep" }] });
    let keep_req = rig.request(one, "session/prompt", prompt_keep);
    let asked_keep = rig.take("session/prompt");
    rig.answer(&asked_keep, json!({ "messageId": "m-keep" }));
    assert!(Rig::answer_to(&rig.drain(one), keep_req).is_ok());
    rig.update(
        "h-1",
        &json!({ "sessionUpdate": "state_update", "state": "idle", "stopReason": "end_turn" }),
    );
    let close_req = rig.request(one, "session/close", json!({ "sessionId": id }));
    let close_ask = rig.take("session/close");
    rig.answer(&close_ask, json!({}));
    assert!(Rig::answer_to(&rig.drain(one), close_req).is_ok());

    let two = rig.client();
    let cold = json!({
        "sessionId": id,
        "prompt": [{ "type": "text", "text": "again" }],
        "idempotencyKey": "k-cold"
    });
    let r1 = rig.request(two, "session/prompt", cold.clone());
    let r2 = rig.request(two, "session/prompt", cold);
    let resume_ask = rig.take("session/resume");
    rig.feed(localixd_core::Input::from_harness(
        resume_ask.conn,
        localixd_contracts::frame::Inbound::Answer {
            ask: resume_ask.ask,
            result: Err(localixd_contracts::acp::Error::internal_error()),
        },
    ));
    let got = rig.drain(two);
    assert_eq!(Rig::answer_to(&got, r1), Err(-32603));
    assert_eq!(Rig::answer_to(&got, r2), Err(-32603));
}

#[test]
fn closing_a_session_with_an_open_permission_keeps_it_live() {
    let mut rig = Rig::new();
    let one = rig.client();
    let id = rig.new_session(one, "h-1");
    rig.harness_request(
        77,
        "session/request_permission",
        json!({
            "sessionId": "h-1",
            "title": "Run?",
            "options": [{ "optionId": "yes", "name": "Yes", "kind": "allow_once" }]
        }),
    );
    let close = rig.request(one, "session/close", json!({ "sessionId": id }));
    assert_eq!(Rig::answer_to(&rig.drain(one), close), Ok(json!({})));
    assert!(
        !rig.was_asked("session/close"),
        "a session with an open question is not closed in its harness"
    );
    assert_eq!(rig.core.sessions().len(), 1);
}
