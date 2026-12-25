//! A session's queue as its clients see it: a prompt put while a turn runs goes when it ends,
//! with nobody there too; one key is one prompt, however often it is put; a stop, a failed turn
//! and a restart make the queue stand; one taken out never goes; and each race between them. The
//! core in process, the harness and the store answered by the test.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    clippy::too_many_lines,
    reason = "test code: a broken expectation is the test's failure"
)]

#[path = "queue/failures.rs"]
mod failures;
#[path = "queue/kit.rs"]
mod kit;
#[path = "queue/model.rs"]
mod model;
#[path = "queue/props.rs"]
mod props;
#[path = "queue/races.rs"]
mod races;
#[path = "queue/restart.rs"]
mod restart;
#[path = "sessions/rig.rs"]
#[allow(
    dead_code,
    reason = "shared by several test targets, each using part of it"
)]
mod rig;
#[path = "queue/rights.rs"]
mod rights;
#[path = "sessions/seen.rs"]
#[allow(
    dead_code,
    reason = "shared by several test targets, each using part of it"
)]
mod seen;
#[path = "queue/words.rs"]
mod words;

use kit::{Chat, idle};
use rig::{CWD, Rig};
use serde_json::{Value, json};

#[test]
fn with_no_turn_a_prompt_goes_at_once_with_its_key_and_is_kept_before_it_is_answered() {
    let mut chat = Chat::new();
    chat.rig.store_held = Some(Vec::new());
    let req = chat.put("a");
    assert!(chat.answer(req).is_none(), "not before the store has it");
    assert!(!chat.rig.was_asked("session/prompt"));
    chat.rig.release_store();
    assert_eq!(chat.answer(req).unwrap()["state"], "sending");
    let asked = chat.rig.take("session/prompt");
    assert_eq!(asked.params["idempotencyKey"], "a");
    assert_eq!(asked.params["prompt"][0]["text"], "a");
    assert_eq!(asked.params["sessionId"], "h-1");
}

#[test]
fn prompts_put_while_a_turn_runs_go_in_order_as_each_ends_with_no_client_there() {
    let mut chat = Chat::running();
    for key in ["a", "b"] {
        let req = chat.put(key);
        assert_eq!(chat.answer(req).unwrap()["state"], "waiting");
    }
    assert_eq!(chat.keys(), ["a", "b"]);
    let me = chat.me;
    chat.rig.close(me);
    chat.rig.update("h-1", &idle("end_turn"));
    assert_eq!(chat.takes(), "a");
    chat.rig.update("h-1", &idle("end_turn"));
    assert_eq!(chat.takes(), "b");
    chat.rig.update("h-1", &idle("end_turn"));
    assert!(!chat.rig.was_asked("session/prompt"));
    assert!(chat.rig.queues.rows.is_empty(), "nothing is left of them");
}

#[test]
fn every_watcher_is_told_the_whole_queue_and_one_that_opens_it_is_given_it_in_the_answer() {
    let mut chat = Chat::running();
    let phone = chat.watcher();
    chat.put("a");
    chat.put("b");
    assert_eq!(chat.told(phone).unwrap(), ["a", "b"]);
    let tablet = chat.rig.client();
    let params = json!({ "sessionId": chat.id, "cwd": CWD, "mcpServers": [], "replayFrom": { "type": "_ai.localix/page", "turns": 5 } });
    let req = chat.rig.request(tablet, "session/resume", params);
    let got = chat.rig.drain(tablet);
    let answer = Rig::answer_to(&got, req).unwrap();
    let queue = &answer["_meta"]["ai.localix/queue"];
    assert_eq!(queue["prompts"][1]["key"], "b", "{answer}");
    assert_eq!(queue.get("held"), None);
    // Changed by one, seen by all.
    chat.ask_as(phone, "remove", "a");
    assert_eq!(chat.told(tablet).unwrap(), ["b"]);
}

#[test]
fn a_client_that_did_not_name_the_extension_is_told_nothing_of_it() {
    let mut chat = Chat::running();
    let plain = chat.plain_watcher();
    chat.put("a");
    assert_eq!(chat.told(plain), None);
}

#[test]
fn a_heavy_prompt_is_told_light_and_got_whole() {
    let mut chat = Chat::running();
    let picture = "A".repeat(9_000);
    let blocks = json!([
        { "type": "text", "text": "x".repeat(5_000) },
        { "type": "image", "mimeType": "image/png", "data": picture },
    ]);
    chat.put_blocks("a", &blocks, &[]);
    let queue = chat.queue();
    let told = &queue["prompts"][0];
    assert_eq!(told["prompt"][0]["text"].as_str().unwrap().len(), 4096);
    assert_eq!(told["prompt"][1]["data"], "");
    assert_eq!(told["left"], 5_000 - 4_096 + 9_000);
    let req = chat.ask("get", "a");
    let whole = chat.answer(req).unwrap();
    assert_eq!(whole["prompt"], blocks);
    assert_eq!(whole["state"], "waiting");
    // And whole is what the agent gets.
    chat.rig.update("h-1", &idle("end_turn"));
    assert_eq!(chat.rig.take("session/prompt").params["prompt"], blocks);
}

#[test]
fn a_prompt_takes_the_place_of_those_it_names_all_or_none() {
    let mut chat = Chat::running();
    for key in ["a", "b", "c"] {
        chat.put(key);
    }
    let req = chat.put_instead("b2", &["b"]);
    assert_eq!(chat.answer(req).unwrap()["state"], "waiting");
    assert_eq!(chat.keys(), ["a", "b2", "c"], "an edit keeps its place");
    let req = chat.put_instead("x", &["a", "gone"]);
    let refused = chat.answer(req);
    assert_eq!(refused, Some(json!(-32602)));
    assert_eq!(chat.keys(), ["a", "b2", "c"], "nothing changed");
    chat.put_instead("m", &["c", "b2", "a"]);
    assert_eq!(chat.keys(), ["m"], "a merge is where the first of them was");
}

#[test]
fn past_32_prompts_or_32_mib_a_put_is_refused_and_nothing_is_lost() {
    let mut chat = Chat::running();
    for n in 0..32 {
        chat.put(&format!("k{n}"));
    }
    let req = chat.put("over");
    assert_eq!(chat.answer(req), Some(json!(-32602)));
    let why = chat.rig.refusals[&req]["reason"]
        .as_str()
        .unwrap()
        .to_owned();
    assert!(why.contains("at most 32 prompts"), "{why}");
    assert_eq!(chat.keys().len(), 32);
    let mut chat = Chat::running();
    let heavy = json!([{ "type": "text", "text": "x".repeat(17 * 1024 * 1024) }]);
    let first = chat.put_blocks("a", &heavy, &[]);
    assert_eq!(chat.answer(first).unwrap()["state"], "waiting");
    let second = chat.put_blocks("b", &heavy, &[]);
    assert_eq!(chat.answer(second), Some(json!(-32602)));
    let instead = chat.put_blocks("c", &heavy, &["a"]);
    assert_eq!(chat.answer(instead).unwrap()["state"], "waiting");
}

#[test]
fn a_prompt_that_is_none_and_a_session_that_is_none_are_refused() {
    let mut chat = Chat::new();
    let empty = chat.put_blocks("a", &json!([]), &[]);
    assert_eq!(chat.answer(empty), Some(json!(-32602)));
    let odd = chat.put_blocks("a", &json!([{ "type": "text" }]), &[]);
    assert_eq!(chat.answer(odd), Some(json!(-32602)));
    chat.id = "no-such".to_owned();
    let req = chat.put("a");
    assert_eq!(chat.answer(req), Some(json!(-32002)));
}

#[test]
fn a_stop_and_a_failed_turn_make_the_queue_stand_and_resume_lets_it_go_on() {
    for (stop, reason) in [("cancelled", "cancelled"), ("error", "error")] {
        let mut chat = Chat::running();
        chat.put("a");
        chat.put("b");
        chat.rig.update("h-1", &idle(stop));
        assert!(!chat.rig.was_asked("session/prompt"));
        assert_eq!(chat.queue()["held"], json!({ "reason": reason }));
        let more = chat.put("c");
        assert_eq!(chat.answer(more).unwrap()["state"], "waiting");
        assert!(!chat.rig.was_asked("session/prompt"), "one more waits too");
        chat.resume();
        assert_eq!(chat.takes(), "a");
        assert_eq!(chat.queue().get("held"), None);
        chat.rig.update("h-1", &idle("end_turn"));
        assert_eq!(chat.takes(), "b", "and it goes on by itself");
    }
}

#[test]
fn taking_the_last_prompt_out_of_a_queue_that_stands_ends_that() {
    let mut chat = Chat::running();
    chat.put("a");
    chat.rig.update("h-1", &idle("cancelled"));
    let req = chat.ask("remove", "a");
    let answer = chat.answer(req).unwrap();
    assert_eq!(answer, json!({ "removed": true, "state": "removed" }));
    assert_eq!(chat.queue(), json!({ "prompts": [] }));
    let req = chat.put("b");
    assert_eq!(chat.answer(req).unwrap()["state"], "sending");
}

#[test]
fn a_prompt_its_agent_refuses_is_first_again_and_the_queue_says_why_it_stands() {
    let mut chat = Chat::new();
    chat.put("a");
    chat.put("b");
    let asked = chat.rig.take("session/prompt");
    chat.rig.refuse(&asked, -32000, "sign in first");
    let queue = chat.queue();
    assert_eq!(queue["prompts"][0]["key"], "a");
    assert_eq!(
        queue["prompts"][0]["state"], "waiting",
        "it does not have it"
    );
    let held =
        json!({ "reason": "error", "error": { "code": -32000, "message": "sign in first" } });
    assert_eq!(queue["held"], held);
    chat.resume();
    assert_eq!(chat.takes(), "a");
}

#[test]
fn a_session_deleted_takes_its_queue_with_it() {
    let mut chat = Chat::running();
    chat.put("a");
    let (me, id) = (chat.me, chat.id.clone());
    chat.rig
        .request(me, "session/delete", json!({ "sessionId": id }));
    let asked = chat.rig.take("session/delete");
    assert!(
        !chat.rig.was_asked("session/prompt"),
        "its turn's end sends nothing"
    );
    chat.rig.answer(&asked, Value::Null);
    assert_eq!(chat.rig.queues.rows, Vec::new());
    assert!(!chat.rig.was_asked("session/prompt"));
}

#[test]
fn session_prompt_goes_to_the_agent_as_ever_past_the_queue() {
    let mut chat = Chat::running();
    chat.put("a");
    let (me, id) = (chat.me, chat.id.clone());
    let prompt = json!({ "sessionId": id, "prompt": [{ "type": "text", "text": "steer" }] });
    chat.rig.request(me, "session/prompt", prompt);
    let asked = chat.rig.take("session/prompt");
    assert_eq!(asked.params["prompt"][0]["text"], "steer");
    assert_eq!(chat.keys(), ["a"]);
}
