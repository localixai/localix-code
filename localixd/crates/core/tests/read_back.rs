//! A chat the daemon does not remember is shown before its harness has it open (LXD-053). A
//! harness that says it reads a session back (`_meta.sessionRead` of its `initialize` answer)
//! gives a history from disk in a moment, where opening the session starts its program and takes
//! seconds: the client is answered with that history, and the session is opened behind it. A
//! harness that says nothing of it, or refuses to read, opens the session as ever.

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

use chats::{ends, open, page, texts};
use localixd_contracts::access::DeviceGrant;
use localixd_contracts::frame::ReqId;
use localixd_core::Input;
use rig::{Got, Rig};
use serde_json::{Value, json};
use updates::{person, said, state};

/// A daemon started on a folder with one chat of an earlier run, its harness not started yet;
/// `reads` whether the harness reads a session back.
fn restarted(reads: bool) -> (Rig, String) {
    let mut rig = Rig::following(Some("/sessions"));
    if reads {
        rig.harness_meta = json!({ "sessionRead": { "supported": true, "filters": {} } });
    }
    let one = rig.client();
    let id = rig.new_session(one, "h-1");
    rig.update("h-1", &person("u1", "hello"));
    rig.update("h-1", &state("running"));
    rig.update("h-1", &said("a1", "hi there"));
    rig.update("h-1", &state("idle"));
    (rig.restarted(), id)
}

fn asked(rig: &Rig) -> Vec<&str> {
    rig.asked.iter().map(|asked| asked.method).collect()
}

fn answered(got: &[Got], req: ReqId) -> bool {
    got.iter()
        .any(|got| matches!(got, Got::Answer(of, _) if *of == req))
}

/// The harness gives the chat's history, as a read or a replay does.
fn history(rig: &mut Rig) {
    rig.update("h-1", &person("u1", "hello"));
    rig.update("h-1", &said("a1", "hi there"));
    rig.update("h-1", &json!({ "sessionUpdate": "replay_complete" }));
}

#[test]
fn a_chat_is_shown_from_what_its_harness_reads_and_opened_behind() {
    let (mut rig, id) = restarted(true);
    let two = rig.client();
    let req = open(&mut rig, two, &id, &page());
    let read = rig.take("_session/read");
    assert_eq!(
        read.params,
        json!({ "sessionId": "h-1", "cwd": rig::CWD, "replayFrom": { "type": "start" } })
    );
    assert_eq!(
        asked(&rig),
        Vec::<&str>::new(),
        "nothing else is asked first"
    );
    history(&mut rig);
    rig.answer(&read, json!({ "cursorId": "c" }));
    let answer = Rig::answer_to(&rig.drain(two), req).unwrap();
    let page = &answer["_meta"]["ai.localix/page"];
    assert_eq!(texts(&page["updates"]), ["hello", "hi there"]);
    assert_eq!(page["complete"], true);
    // Now its program starts, asked for no history.
    let resumed = rig.take("session/resume");
    assert!(resumed.params.get("replayFrom").is_none());
    // A prompt sent before it has is put once it has.
    let prompt = json!({ "sessionId": id, "prompt": [{ "type": "text", "text": "go on" }] });
    rig.request(two, "session/prompt", prompt);
    assert!(!rig.was_asked("session/prompt"));
    rig.answer(&resumed, json!({ "configOptions": [] }));
    assert!(rig.was_asked("session/prompt"));
}

#[test]
fn a_tail_is_read_back_too_and_sent_once() {
    let (mut rig, id) = restarted(true);
    let two = rig.client();
    let tail = json!({ "type": "_ai.localix/tail", "turns": 6 });
    let req = open(&mut rig, two, &id, &tail);
    let read = rig.take("_session/read");
    history(&mut rig);
    rig.answer(&read, json!({}));
    let got = rig.drain(two);
    assert!(answered(&got, req));
    let updates = Value::Array(Rig::updates(&got));
    assert_eq!(texts(&updates), ["hello", "hi there"]);
    assert!(rig.was_asked("session/resume"));
}

/// ACP v1 has no `replay_complete`: the answer ends the read.
#[test]
fn a_read_whose_end_is_its_answer_alone_is_read_whole() {
    let (mut rig, id) = restarted(true);
    let two = rig.client();
    let req = open(&mut rig, two, &id, &page());
    let read = rig.take("_session/read");
    rig.update("h-1", &person("u1", "hello"));
    rig.update("h-1", &said("a1", "hi there"));
    rig.answer(&read, json!({}));
    let answer = Rig::answer_to(&rig.drain(two), req).unwrap();
    let updates = &answer["_meta"]["ai.localix/page"]["updates"];
    assert_eq!(texts(updates), ["hello", "hi there"]);
}

#[test]
fn a_harness_that_does_not_say_it_reads_opens_the_session_as_ever() {
    let (mut rig, id) = restarted(false);
    let two = rig.client();
    let req = open(&mut rig, two, &id, &page());
    assert_eq!(asked(&rig), ["session/resume"]);
    let resumed = rig.take("session/resume");
    assert_eq!(resumed.params["replayFrom"], json!({ "type": "start" }));
    history(&mut rig);
    assert!(!answered(&rig.drain(two), req));
    rig.answer(&resumed, json!({ "configOptions": [] }));
    assert!(answered(&rig.drain(two), req));
}

/// A client that asked for the whole history is sent each update as it comes, so a read that
/// failed halfway could not be taken back: it is replayed by the opening.
#[test]
fn a_whole_history_is_replayed_by_the_opening() {
    let (mut rig, id) = restarted(true);
    let two = rig.client();
    open(&mut rig, two, &id, &json!({ "type": "start" }));
    assert_eq!(asked(&rig), ["session/resume"]);
}

#[test]
fn a_read_refused_halfway_is_forgotten_and_the_session_opened_as_ever() {
    let (mut rig, id) = restarted(true);
    let two = rig.client();
    let req = open(&mut rig, two, &id, &page());
    let read = rig.take("_session/read");
    rig.update("h-1", &person("u1", "hello"));
    rig.refuse(&read, -32603, "the file is torn");
    assert!(!answered(&rig.drain(two), req));
    let resumed = rig.take("session/resume");
    assert_eq!(resumed.params["replayFrom"], json!({ "type": "start" }));
    history(&mut rig);
    rig.answer(&resumed, json!({ "configOptions": [] }));
    let answer = Rig::answer_to(&rig.drain(two), req).unwrap();
    let updates = &answer["_meta"]["ai.localix/page"]["updates"];
    assert_eq!(texts(updates), ["hello", "hi there"], "each said once");
}

#[test]
fn a_harness_that_ends_while_it_reads_is_started_again_to_open_the_session() {
    let (mut rig, id) = restarted(true);
    let two = rig.client();
    let req = open(&mut rig, two, &id, &page());
    rig.take("_session/read");
    ends(&mut rig, false);
    let resumed = rig.take("session/resume");
    assert_eq!(resumed.params["replayFrom"], json!({ "type": "start" }));
    history(&mut rig);
    rig.answer(&resumed, json!({ "configOptions": [] }));
    assert!(answered(&rig.drain(two), req));
}

/// The device that asked for the chat may read it no more once it was read: it is refused, and the
/// client waiting behind it is still given the chat.
#[test]
fn a_chat_read_for_a_device_narrowed_out_meanwhile_is_given_to_the_next_client() {
    let (mut rig, id) = restarted(true);
    let phone = |folders| DeviceGrant {
        device: "web-3fa2c9d1".to_owned().try_into().unwrap(),
        folders,
        ..DeviceGrant::owner()
    };
    let them = rig.client_with(phone(None));
    let me = rig.client();
    let refused = open(&mut rig, them, &id, &page());
    let next = open(&mut rig, me, &id, &page());
    let read = rig.take("_session/read");
    let narrowed = phone(Some(vec!["/elsewhere".to_owned()]));
    rig.feed(Input::Grants(vec![DeviceGrant::owner(), narrowed]));
    history(&mut rig);
    rig.answer(&read, json!({}));
    let got = rig.drain(them);
    assert_eq!(Rig::answer_to(&got, refused), Err(-32003));
    assert_eq!(Rig::updates(&got), Vec::<Value>::new());
    if rig.was_asked("_session/read") {
        let read = rig.take("_session/read");
        history(&mut rig);
        rig.answer(&read, json!({}));
    }
    let answer = Rig::answer_to(&rig.drain(me), next).unwrap();
    let updates = &answer["_meta"]["ai.localix/page"]["updates"];
    assert_eq!(texts(updates), ["hello", "hi there"]);
}

/// The harness says whether it reads as it starts; one that never starts is never asked, and the
/// client hears why, as of any opening.
#[test]
fn a_harness_that_does_not_start_is_the_openings_error() {
    let (mut rig, id) = restarted(true);
    rig.silent = true;
    let two = rig.client();
    let req = open(&mut rig, two, &id, &page());
    assert!(!answered(&rig.drain(two), req));
    for _ in 0..4 {
        if answered(rig.got.get(&two).map_or(&[], Vec::as_slice), req) {
            break;
        }
        ends(&mut rig, false);
    }
    assert!(Rig::answer_to(&rig.drain(two), req).is_err());
}

#[test]
fn a_chat_closed_while_it_is_read_is_answered_and_not_kept_open() {
    let (mut rig, id) = restarted(true);
    let two = rig.client();
    let req = open(&mut rig, two, &id, &page());
    let read = rig.take("_session/read");
    let close = rig.request(two, "session/close", json!({ "sessionId": id }));
    history(&mut rig);
    rig.answer(&read, json!({}));
    let got = rig.drain(two);
    assert!(answered(&got, req) && answered(&got, close), "{got:?}");
    assert!(
        !rig.was_asked("session/resume"),
        "nobody is there to open it for"
    );
    rig.update("h-1", &said("a2", "later"));
    assert_eq!(Rig::updates(&rig.drain(two)), Vec::<Value>::new());
}

/// The next chat of a harness that runs is read at once.
#[test]
fn a_second_client_meanwhile_waits_for_its_turn_and_gets_the_same() {
    let (mut rig, id) = restarted(true);
    let (two, three) = (rig.client(), rig.client());
    let first = open(&mut rig, two, &id, &page());
    let second = open(&mut rig, three, &id, &page());
    let read = rig.take("_session/read");
    history(&mut rig);
    rig.answer(&read, json!({}));
    assert!(answered(&rig.drain(two), first));
    let resumed = rig.take("session/resume");
    rig.answer(&resumed, json!({ "configOptions": [] }));
    let answer = Rig::answer_to(&rig.drain(three), second).unwrap();
    let updates = &answer["_meta"]["ai.localix/page"]["updates"];
    assert_eq!(texts(updates), ["hello", "hi there"]);
}

/// A read withdrawn for its silence may still say its end once the next one is asked: that end is
/// not the next one's, which would then be taken for a chat with nothing in it.
#[test]
fn the_late_end_of_a_withdrawn_read_does_not_end_the_next_with_nothing() {
    let (mut rig, id) = restarted(true);
    let two = rig.client();
    let late = open(&mut rig, two, &id, &page());
    rig.take("_session/read");
    rig.tick(localixd_core::sessions::OPEN_MS + 1_000);
    assert!(Rig::answer_to(&rig.drain(two), late).is_err());
    let req = open(&mut rig, two, &id, &page());
    let read = rig.take("_session/read");
    rig.update("h-1", &json!({ "sessionUpdate": "replay_complete" }));
    rig.refuse(&read, -32603, "the file is torn");
    assert!(!answered(&rig.drain(two), req));
    let resumed = rig.take("session/resume");
    history(&mut rig);
    rig.answer(&resumed, json!({ "configOptions": [] }));
    let answer = Rig::answer_to(&rig.drain(two), req).unwrap();
    let updates = &answer["_meta"]["ai.localix/page"]["updates"];
    assert_eq!(texts(updates), ["hello", "hi there"]);
}

/// A client waiting behind an opening that failed is given what was seen of the running turn, and
/// told that it runs: that is how it knows to ask for the rest once the turn ended.
#[test]
fn a_page_of_nothing_seen_says_that_a_turn_runs_and_that_it_is_not_all() {
    let (mut rig, id) = restarted(false);
    let one = rig.client();
    open(&mut rig, one, &id, &Value::Null);
    let opened = rig.take("session/resume");
    rig.answer(&opened, json!({ "configOptions": [] }));
    let (two, three) = (rig.client(), rig.client());
    open(&mut rig, two, &id, &page());
    let waiting = open(&mut rig, three, &id, &page());
    let replay = rig.take("session/resume");
    // The turn began while the history was given, and the harness gave up on that.
    rig.update("h-1", &state("running"));
    rig.refuse(&replay, -32603, "the file is torn");
    let answer = Rig::answer_to(&rig.drain(three), waiting).unwrap();
    let page = &answer["_meta"]["ai.localix/page"];
    assert_eq!(page["complete"], false);
    assert_eq!(page["updates"].as_array().unwrap().len(), 1);
    assert_eq!(page["updates"][0]["update"]["state"], "running");
}
