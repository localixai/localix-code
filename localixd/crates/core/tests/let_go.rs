//! A chat whose harness lets it go (LXD-053): an agent's program writes lines of its own into the
//! chat's file as it ends, stopped once idle or closed past the held bound. The daemon compares
//! the file before it has the chat let go, so those lines are the harness's own and the chat is
//! remembered; one gone on with outside before that, or after a stop that did not come, is
//! replayed.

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

use chats::{DIR, a_turn, ends, file, kinds, models, open, page, print, texts};
use localixd_core::harnesses::IDLE_MS;
use localixd_core::sessions::OWN_WRITES_MS;
use rig::{Got, Rig};
use serde_json::{Value, json};

/// The harness's process stops itself, as the daemon has it do once nothing used it for a while;
/// as it ends it writes lines of its own into the file.
fn stops_as_idle(rig: &mut Rig, theirs: &str) {
    let stops = rig.stops;
    rig.tick(IDLE_MS + 1_000);
    assert_eq!(rig.stops, stops + 1, "stopped once idle");
    rig.prints.insert(file(theirs), print(130));
    ends(rig, true);
    rig.tick(OWN_WRITES_MS + 1_000);
    rig.asked.clear();
}

/// What an agent writes into a chat's file as its program ends is no word of anybody's.
#[test]
fn a_chat_is_remembered_whatever_its_harness_writes_as_it_is_stopped() {
    let mut rig = Rig::following(Some(DIR));
    let one = rig.client();
    let id = a_turn(&mut rig, one, "h-1");
    rig.close(one);
    stops_as_idle(&mut rig, "h-1");
    let two = rig.client();
    let req = open(&mut rig, two, &id, &page());
    let answer = Rig::answer_to(&rig.drain(two), req).unwrap();
    let page = &answer["_meta"]["ai.localix/page"];
    assert_eq!(texts(&page["updates"]), ["hello", "hi there"]);
}

/// An agent says its commands anew each time it opens a chat: whoever comes back is told the last
/// of them once, and a page leaves them to the answer it comes in, which has them.
#[test]
fn a_chat_come_back_to_many_times_says_its_commands_once() {
    const COMMANDS: &str = "available_commands_update";
    let mut rig = Rig::following(Some(DIR));
    let one = rig.client();
    let id = a_turn(&mut rig, one, "h-1");
    rig.close(one);
    for _ in 0..3 {
        stops_as_idle(&mut rig, "h-1");
        let two = rig.client();
        open(&mut rig, two, &id, &page());
        let resumed = rig.take("session/resume");
        rig.answer(&resumed, json!({ "configOptions": models("a") }));
        for names in [&["plan"][..], &["plan", "review"]] {
            let named: Vec<Value> = (names.iter())
                .map(|name| json!({ "name": name, "description": name }))
                .collect();
            rig.update(
                "h-1",
                &json!({ "sessionUpdate": COMMANDS, "availableCommands": named }),
            );
        }
        rig.tick(OWN_WRITES_MS + 1_000);
        rig.close(two);
    }
    let three = rig.client();
    let req = open(&mut rig, three, &id, &page());
    let answer = Rig::answer_to(&rig.drain(three), req).unwrap();
    let updates = &answer["_meta"]["ai.localix/page"]["updates"];
    assert_eq!(texts(updates), ["hello", "hi there"]);
    assert!(!kinds(updates).contains(&COMMANDS), "{updates}");
    assert_eq!(answer["availableCommands"][1]["name"], "review");
    let four = rig.client();
    open(&mut rig, four, &id, &json!({ "type": "start" }));
    let updates = Rig::updates(&rig.drain(four));
    let told: Vec<&Value> = (updates.iter())
        .map(|note| &note["update"])
        .filter(|update| update["sessionUpdate"] == COMMANDS)
        .collect();
    assert_eq!(told.len(), 1, "{told:?}");
    assert_eq!(told[0]["availableCommands"][1]["name"], "review");
}

/// Gone on with in the agent's own program while its harness idled here: that is no line of the
/// harness's end.
#[test]
fn a_chat_gone_on_with_outside_before_its_harness_stopped_is_replayed() {
    let mut rig = Rig::following(Some(DIR));
    let one = rig.client();
    let id = a_turn(&mut rig, one, "h-1");
    rig.close(one);
    rig.prints.insert(file("h-1"), print(200));
    stops_as_idle(&mut rig, "h-1");
    let two = rig.client();
    let req = open(&mut rig, two, &id, &page());
    let got = rig.drain(two);
    assert!(Rig::answer_to(&got, req).is_err(), "{got:?}");
    let resumed = rig.take("session/resume");
    assert_eq!(resumed.params["replayFrom"], json!({ "type": "start" }));
}

/// A client that comes back while the files are compared keeps the process.
#[test]
fn a_harness_used_again_while_its_files_are_compared_is_not_stopped() {
    let mut rig = Rig::following(Some(DIR));
    let one = rig.client();
    let id = a_turn(&mut rig, one, "h-1");
    rig.close(one);
    let stops = rig.stops;
    rig.prints_held = Some(Vec::new());
    rig.tick(IDLE_MS + 1_000);
    assert_eq!(rig.stops, stops, "the files are compared first");
    let two = rig.client();
    open(&mut rig, two, &id, &page());
    rig.release_prints();
    assert_eq!(rig.stops, stops, "somebody opens a chat of it");
    let got = rig.drain(two);
    assert_eq!(
        Rig::answers(&got).len(),
        1,
        "and the client is answered: {got:?}"
    );
}

/// A stop that did not come leaves nothing to go by: a chat gone on with outside after it, its
/// harness ending by itself then, is replayed.
#[test]
fn a_chat_gone_on_with_outside_after_a_stop_that_did_not_come_is_replayed() {
    let mut rig = Rig::following(Some(DIR));
    let one = rig.client();
    let id = a_turn(&mut rig, one, "h-1");
    let other = a_turn(&mut rig, one, "h-2");
    rig.close(one);
    rig.prints_held = Some(Vec::new());
    rig.tick(IDLE_MS + 1_000);
    let two = rig.client();
    open(&mut rig, two, &other, &page());
    rig.release_prints();
    assert_eq!(rig.stops, 0, "the other chat is used again");
    rig.prints.insert(file("h-1"), print(200));
    ends(&mut rig, false);
    rig.tick(OWN_WRITES_MS + 1_000);
    rig.asked.clear();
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

/// Past the held bound a chat left longest ago is closed in its harness; the daemon remembers it
/// all the same, its model with it.
#[test]
fn a_chat_closed_in_its_harness_is_remembered() {
    let mut rig = Rig::following(Some(DIR));
    let one = rig.client();
    let ids: Vec<String> = (0..12)
        .map(|at| {
            let id = a_turn(&mut rig, one, &format!("h-{at}"));
            rig.request(one, "session/close", json!({ "sessionId": id }));
            id
        })
        .collect();
    let closed = rig.take("session/close");
    assert_eq!(closed.params["sessionId"], "h-0");
    // Its program ends with that, and writes lines of its own.
    rig.prints.insert(file("h-0"), print(130));
    rig.answer(&closed, json!({}));
    rig.tick(60_000);
    rig.asked.clear();
    let req = open(&mut rig, one, &ids[0], &page());
    let answer = Rig::answer_to(&rig.drain(one), req).unwrap();
    let page = &answer["_meta"]["ai.localix/page"];
    assert_eq!(texts(&page["updates"]), ["hello", "hi there"]);
    assert_eq!(answer["configOptions"][0]["currentValue"], "fake/a");
    assert_eq!(rig.take("session/resume").params["sessionId"], "h-0");
}
