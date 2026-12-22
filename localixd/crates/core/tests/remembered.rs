//! A chat the daemon remembers opens at once (LXD-053): its history whole in memory and its file
//! as the daemon's own work left it, a client is answered from memory although the session is not
//! open in its harness now (its process ended after a while of nobody watching, or it was closed
//! there past the held bound). The harness opens it behind the client, asked for no history; what
//! the client asks of it meanwhile waits for that. A file changed since is replayed as before.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    reason = "test code: a broken expectation is the test's failure"
)]

#[path = "sessions/chats.rs"]
#[allow(dead_code, reason = "shared by several targets, each using part of it")]
mod chats;
#[path = "sessions/rig.rs"]
#[allow(dead_code, reason = "shared by several targets, each using part of it")]
mod rig;
#[path = "sessions/seen.rs"]
#[allow(dead_code, reason = "shared by several targets, each using part of it")]
mod seen;
#[path = "sessions/updates.rs"]
#[allow(dead_code, reason = "shared by several targets, each using part of it")]
mod updates;

use chats::{DIR, a_turn, ends, file, models, open, page, print, prompt, texts};
use rig::{Got, Rig};
use serde_json::{Value, json};
use updates::{said, state};

/// A chat of one turn whose harness has stopped since, and who watched it left.
fn stopped() -> (Rig, String) {
    let mut rig = Rig::following(Some(DIR));
    let one = rig.client();
    let id = a_turn(&mut rig, one, "h-1");
    rig.close(one);
    ends(&mut rig, true);
    rig.tick(60_000);
    rig.asked.clear();
    (rig, id)
}

#[test]
fn a_chat_whose_harness_stopped_is_answered_at_once_while_it_starts_again() {
    let (mut rig, id) = stopped();
    let two = rig.client();
    let req = open(&mut rig, two, &id, &page());
    let answer = Rig::answer_to(&rig.drain(two), req).unwrap();
    let page = &answer["_meta"]["ai.localix/page"];
    assert_eq!(texts(&page["updates"]), ["hello", "hi there"]);
    assert_eq!(page["complete"], true);
    assert_eq!(answer["configOptions"][0]["currentValue"], "fake/a");
    // The harness opens it behind, and is not asked for the history again.
    let resumed = rig.take("session/resume");
    assert_eq!(resumed.params["sessionId"], "h-1");
    assert!(resumed.params.get("replayFrom").is_none());
}

#[test]
fn every_way_to_open_a_remembered_chat_is_answered_at_once() {
    for from in [
        Value::Null,
        json!({ "type": "start" }),
        json!({ "type": "_ai.localix/tail", "turns": 6 }),
    ] {
        let (mut rig, id) = stopped();
        let two = rig.client();
        let req = open(&mut rig, two, &id, &from);
        let got = rig.drain(two);
        assert!(Rig::answer_to(&got, req).is_ok(), "{from}");
        let updates = Value::Array(Rig::updates(&got));
        let expected: &[&str] = if from.is_null() {
            &[]
        } else {
            &["hello", "hi there"]
        };
        assert_eq!(texts(&updates), expected, "{from}");
        assert!(rig.was_asked("session/resume"), "{from}");
    }
}

/// A client back with the cursor it left at holds the chat already.
#[test]
fn a_client_back_at_its_cursor_is_answered_at_once() {
    let mut rig = Rig::following(Some(DIR));
    let one = rig.client();
    let id = a_turn(&mut rig, one, "h-1");
    let req = open(&mut rig, one, &id, &page());
    let answer = Rig::answer_to(&rig.drain(one), req).unwrap();
    let cursor = answer["_meta"]["ai.localix/page"]["cursor"].clone();
    rig.close(one);
    ends(&mut rig, true);
    rig.tick(60_000);
    let two = rig.client();
    let after = json!({ "type": "_ai.localix/page", "turns": 6, "after": cursor });
    let req = open(&mut rig, two, &id, &after);
    let answer = Rig::answer_to(&rig.drain(two), req).unwrap();
    let page = &answer["_meta"]["ai.localix/page"];
    assert_eq!(page["from"], "after");
    assert_eq!(page["updates"], json!([]));
    assert!(rig.was_asked("session/resume"));
}

#[test]
fn a_prompt_sent_meanwhile_is_put_once_the_harness_has_the_chat_open() {
    let (mut rig, id) = stopped();
    let two = rig.client();
    open(&mut rig, two, &id, &page());
    let prompted = prompt(&mut rig, two, &id);
    assert!(!rig.was_asked("session/prompt"));
    let resumed = rig.take("session/resume");
    rig.answer(&resumed, json!({ "configOptions": models("a") }));
    let asked = rig.take("session/prompt");
    assert_eq!(asked.params["sessionId"], "h-1");
    rig.answer(&asked, json!({ "messageId": "m-1" }));
    assert!(Rig::answer_to(&rig.drain(two), prompted).is_ok());
    // What the turn adds follows what was given from memory.
    rig.update("h-1", &state("running"));
    rig.update("h-1", &said("a2", "gone on"));
    let updates = Value::Array(Rig::updates(&rig.drain(two)));
    assert!(texts(&updates).contains(&"gone on".to_owned()));
}

/// What the client was told of the session from memory is put right once the harness says it.
#[test]
fn options_the_harness_says_otherwise_are_told_once_it_has_the_chat_open() {
    let (mut rig, id) = stopped();
    let two = rig.client();
    open(&mut rig, two, &id, &page());
    rig.drain(two);
    let resumed = rig.take("session/resume");
    rig.answer(&resumed, json!({ "configOptions": models("b") }));
    let updates = Rig::updates(&rig.drain(two));
    let told: Vec<&Value> = (updates.iter())
        .map(|note| &note["update"])
        .filter(|update| update["sessionUpdate"] == "config_option_update")
        .collect();
    assert_eq!(told.len(), 1);
    assert_eq!(told[0]["configOptions"][0]["currentValue"], "fake/b");

    // The same options are not told again.
    let (mut rig, id) = stopped();
    let two = rig.client();
    open(&mut rig, two, &id, &page());
    rig.drain(two);
    let resumed = rig.take("session/resume");
    rig.answer(&resumed, json!({ "configOptions": models("a") }));
    assert_eq!(rig.drain(two), Vec::<Got>::new());
}

#[test]
fn a_chat_that_cannot_be_opened_stays_and_its_next_prompt_says_why() {
    let (mut rig, id) = stopped();
    let two = rig.client();
    let req = open(&mut rig, two, &id, &page());
    assert!(Rig::answer_to(&rig.drain(two), req).is_ok());
    let resumed = rig.take("session/resume");
    rig.refuse(&resumed, -32000, "Authentication required");
    assert_eq!(
        rig.drain(two),
        Vec::<Got>::new(),
        "nobody asked for the opening"
    );
    let prompted = prompt(&mut rig, two, &id);
    let again = rig.take("session/resume");
    rig.refuse(&again, -32000, "Authentication required");
    assert_eq!(Rig::answer_to(&rig.drain(two), prompted), Err(-32000));
}

#[test]
fn a_chat_whose_file_changed_since_is_replayed_by_its_harness() {
    let (mut rig, id) = stopped();
    rig.prints.insert(file("h-1"), print(240));
    let two = rig.client();
    let req = open(&mut rig, two, &id, &page());
    let got = rig.drain(two);
    assert!(
        !got.iter()
            .any(|got| matches!(got, Got::Answer(of, _) if *of == req)),
        "nothing old is shown: {got:?}"
    );
    let resumed = rig.take("session/resume");
    assert_eq!(resumed.params["replayFrom"], json!({ "type": "start" }));
}

/// A chat opened and left again before its harness had it is let go as any idle one.
#[test]
fn a_chat_left_before_its_harness_opened_it_does_not_stay_open_for_nobody() {
    let (mut rig, id) = stopped();
    let two = rig.client();
    open(&mut rig, two, &id, &page());
    rig.close(two);
    let resumed = rig.take("session/resume");
    rig.answer(&resumed, json!({ "configOptions": models("a") }));
    let three = rig.client();
    let req = open(&mut rig, three, &id, &page());
    assert!(Rig::answer_to(&rig.drain(three), req).is_ok());
}
