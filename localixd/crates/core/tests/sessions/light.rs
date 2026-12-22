//! A long history read light (LXD-055): a page's or a tail's steps come without their heavy parts and say
//! so, a step is read whole when it is opened, and a chat past the daemon's bounds keeps what was
//! said, says truly whether it is all, and never waits for its harness again.

use serde_json::{Value, json};

use super::rig::{CWD, Rig};
use super::updates::{person, said, state, text};

const HISTORY: &str = "_ai.localix/session/history";
const STEP: &str = "_ai.localix/session/step";
const LEFT: &str = "ai.localix/left";

/// A step that read a picture of `size` bytes, the picture said twice as harnesses do.
fn picture(call: &str, size: usize) -> Value {
    let data = "A".repeat(size);
    json!({
        "sessionUpdate": "tool_call_update", "toolCallId": call, "title": "Read shot.png", "status": "completed",
        "content": [{ "type": "content", "content": { "type": "image", "mimeType": "image/png", "data": data } }],
        "rawOutput": [{ "type": "image", "data": data }],
    })
}

fn turn(rig: &mut Rig, n: usize, steps: usize, size: usize) {
    rig.update("h-1", &person(&format!("u{n}"), &format!("ask {n}")));
    rig.update("h-1", &state("running"));
    for step in 0..steps {
        rig.update("h-1", &picture(&format!("t{n}-{step}"), size));
    }
    rig.update("h-1", &said(&format!("a{n}"), &format!("answer {n}")));
}

fn ended(rig: &mut Rig) {
    rig.update("h-1", &state("idle"));
}

/// The page a new client opens the session with.
fn opened(rig: &mut Rig, id: &str, bounds: &Value) -> Value {
    let conn = rig.client();
    let mut from = bounds.clone();
    from["type"] = "_ai.localix/page".into();
    let params = json!({ "sessionId": id, "cwd": CWD, "mcpServers": [], "replayFrom": from });
    let req = rig.request(conn, "session/resume", params);
    let answer = Rig::answer_to(&rig.drain(conn), req).unwrap();
    answer["_meta"]["ai.localix/page"].clone()
}

fn asked(rig: &mut Rig, method: &str, params: Value) -> Value {
    let conn = rig.client();
    let req = rig.request(conn, method, params);
    Rig::answer_to(&rig.drain(conn), req).unwrap()
}

/// Every text said in the session from `page` back, oldest first, and the last page's `complete`.
fn read_back(rig: &mut Rig, id: &str, mut page: Value) -> (Vec<String>, bool) {
    let of = |updates: &Value| -> Vec<String> {
        let inner = |note: &Value| note.get("update").cloned().unwrap_or_else(|| note.clone());
        (updates.as_array().unwrap().iter())
            .map(|note| text(&json!({ "update": inner(note) })))
            .filter(|said| !said.is_empty())
            .collect()
    };
    let mut texts = of(&page["updates"]);
    while let Some(before) = page["older"].as_str() {
        let params = json!({ "sessionId": id, "before": before, "turns": 5, "bytes": 65_536, "light": true });
        page = asked(rig, HISTORY, params);
        assert_ne!(page["expired"], true);
        texts.splice(0..0, of(&page["updates"]));
    }
    (texts, page["complete"] == true)
}

fn conversation(turns: usize) -> Vec<String> {
    (0..turns)
        .flat_map(|n| [format!("ask {n}"), format!("answer {n}")])
        .collect()
}

#[test]
fn a_light_page_leaves_a_steps_picture_out_and_the_step_is_read_whole() {
    let mut rig = Rig::following(Some("/sessions"));
    let one = rig.client();
    let id = rig.new_session(one, "h-1");
    turn(&mut rig, 0, 1, 50_000);
    ended(&mut rig);
    let light = opened(&mut rig, &id, &json!({ "light": true }));
    let step = &light["updates"][1]["update"];
    assert_eq!(step["title"], "Read shot.png");
    assert_eq!(step["content"][0]["content"]["data"], "");
    assert_eq!(step["rawOutput"], Value::Null);
    assert_eq!(step["_meta"][LEFT], 50_000);
    // A client that does not ask for it so is given the whole, as before.
    let whole = opened(&mut rig, &id, &json!({ "turns": 6 }));
    let step = &whole["updates"][1]["update"];
    assert_eq!(step["rawOutput"][0]["data"].as_str().unwrap().len(), 50_000);
    let read = asked(
        &mut rig,
        STEP,
        json!({ "sessionId": id, "toolCallId": "t0-0" }),
    );
    let picture = &read["updates"][0]["content"][0]["content"]["data"];
    assert_eq!(picture.as_str().unwrap().len(), 50_000);
    assert_eq!(read["updates"].as_array().unwrap().len(), 1);
    let none = asked(
        &mut rig,
        STEP,
        json!({ "sessionId": id, "toolCallId": "t9" }),
    );
    assert_eq!(none, json!({ "updates": [] }));
}

/// What a new client that opens the session with a light tail is sent, a step's updates alone.
fn tailed(rig: &mut Rig, id: &str, answer: bool) -> Vec<Value> {
    let conn = rig.client();
    let params = json!({ "sessionId": id, "cwd": CWD, "mcpServers": [],
        "replayFrom": { "type": "_ai.localix/tail", "turns": 3, "light": true } });
    rig.request(conn, "session/resume", params);
    if answer {
        let asked = rig.take("session/resume");
        turn(rig, 0, 1, 50_000);
        rig.update("h-1", &json!({ "sessionUpdate": "replay_complete" }));
        rig.answer(&asked, json!({ "configOptions": [] }));
    }
    let mut updates = Rig::updates(&rig.drain(conn));
    assert!(
        updates
            .iter()
            .any(|note| note["update"]["sessionUpdate"] == "replay_complete")
    );
    updates.retain(|note| note["update"]["toolCallId"].is_string());
    updates
}

/// A step as a light history gives it: its picture left out, and said to be.
fn is_light(note: &Value) {
    let step = &note["update"];
    assert_eq!(step["title"], "Read shot.png");
    let picture = step["content"][0]["content"]["data"].as_str();
    assert_eq!(picture.map(str::len), Some(0));
    assert_eq!(step["rawOutput"], Value::Null);
    assert_eq!(step["_meta"][LEFT], 50_000);
}

#[test]
fn a_light_tail_leaves_a_steps_picture_out_as_a_light_page_does() {
    let mut rig = Rig::following(Some("/sessions"));
    let one = rig.client();
    let id = rig.new_session(one, "h-1");
    turn(&mut rig, 0, 1, 50_000);
    ended(&mut rig);
    let steps = tailed(&mut rig, &id, false);
    assert_eq!(steps.len(), 1);
    is_light(&steps[0]);
    // What the turn that runs did so far is history to a client that opens the chat now.
    turn(&mut rig, 1, 1, 50_000);
    let steps = tailed(&mut rig, &id, false);
    assert_eq!(steps.len(), 2);
    steps.iter().for_each(is_light);
}

#[test]
fn a_light_tail_of_a_replay_is_light() {
    let mut rig = Rig::new();
    let one = rig.client();
    let id = rig.new_session(one, "h-1");
    let steps = tailed(&mut rig, &id, true);
    assert_eq!(steps.len(), 1);
    is_light(&steps[0]);
}

/// Forty pictures of a turn are one page's light steps, where each was a page of its own.
#[test]
fn a_light_page_holds_the_turns_a_whole_one_had_no_room_for() {
    let mut rig = Rig::following(Some("/sessions"));
    let one = rig.client();
    let id = rig.new_session(one, "h-1");
    for n in 0..4 {
        turn(&mut rig, n, 10, 100_000);
        ended(&mut rig);
    }
    let bounds = json!({ "turns": 6, "bytes": 393_216, "light": true });
    let light = opened(&mut rig, &id, &bounds);
    assert_eq!(light["complete"], true);
    assert_eq!(light["older"], Value::Null);
    assert_eq!(read_back(&mut rig, &id, light), (conversation(4), true));
}

#[test]
fn a_chat_past_the_bounds_keeps_every_word_and_opens_from_memory() {
    let mut rig = Rig::following(Some("/sessions"));
    let one = rig.client();
    let id = rig.new_session(one, "h-1");
    // Twenty-four megabytes of pictures, each said twice: past what is kept of a session.
    for n in 0..30 {
        turn(&mut rig, n, 4, 100_000);
        ended(&mut rig);
    }
    rig.drain(one);
    let page = opened(
        &mut rig,
        &id,
        &json!({ "turns": 3, "bytes": 65_536, "light": true }),
    );
    assert!(!rig.was_asked("session/resume"));
    assert_eq!(read_back(&mut rig, &id, page), (conversation(30), true));
}

/// A turn that runs for hours is read as any history is, a page at a time, its state said last.
#[test]
fn a_page_of_a_running_turn_is_bounded_and_the_rest_of_it_is_read_back() {
    let mut rig = Rig::following(Some("/sessions"));
    let one = rig.client();
    let id = rig.new_session(one, "h-1");
    rig.update("h-1", &person("u0", "ask"));
    rig.update("h-1", &state("running"));
    for n in 0..200 {
        rig.update(
            "h-1",
            &said(&format!("a{n}"), &format!("{n} {}", "x".repeat(1_000))),
        );
    }
    let page = opened(&mut rig, &id, &json!({ "bytes": 16_384, "light": true }));
    let updates = page["updates"].as_array().unwrap();
    assert!(updates.len() < 20, "{}", updates.len());
    assert_eq!(updates.last().unwrap()["update"]["state"], "running");
    let (texts, complete) = read_back(&mut rig, &id, page);
    assert_eq!(texts.len(), 201);
    assert!(complete);
    // Opened whole, it says the turn runs too.
    let two = rig.client();
    let params =
        json!({ "sessionId": id, "cwd": CWD, "mcpServers": [], "replayFrom": { "type": "start" } });
    rig.request(two, "session/resume", params);
    let updates = Rig::updates(&rig.drain(two));
    assert!(
        updates
            .iter()
            .any(|note| note["update"]["state"] == "running")
    );
}
