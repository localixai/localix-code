//! What a word means that comes twice, late, or from somebody else: a person's word to go on made
//! again since its answer was lost, a message written while the queue stands, an agent's error that
//! wears the number of one of the daemon's own, and what one client writes beside its words.

use serde_json::json;

use crate::kit::{Chat, idle, keys};

fn stops(chat: &Chat) -> usize {
    let stops = (chat.rig.notified.iter()).filter(|(method, _)| *method == "session/cancel");
    stops.count()
}

#[test]
fn a_resume_made_again_lets_go_of_no_hold_that_came_after_it() {
    let mut chat = Chat::running();
    for key in ["b", "c"] {
        chat.put(key);
    }
    chat.rig.update("h-1", &idle("cancelled"));
    let stands = chat.queue()["stands"].clone();
    chat.again(None, &stands);
    assert_eq!(chat.takes(), "b", "said once, it is done");
    // The answer was lost. Another device stops the chat before the client is back.
    chat.stop();
    let late = chat.again(None, &stands);
    chat.rig.update("h-1", &idle("cancelled"));
    assert_eq!(chat.answer(late), Some(json!({})));
    assert!(!chat.rig.was_asked("session/prompt"));
    assert_eq!(chat.queue()["held"]["reason"], "cancelled");
    chat.again(None, &stands);
    assert!(!chat.rig.was_asked("session/prompt"), "nor once it stands");
    let stands = chat.queue()["stands"].clone();
    chat.again(None, &stands);
    assert_eq!(chat.takes(), "c", "a new word does");
}

#[test]
fn a_word_made_again_gives_an_agent_nothing_it_may_have() {
    for (what, key) in [("resume", None), ("now", Some("a"))] {
        let mut chat = Chat::running();
        chat.put("a");
        chat.rig.update("h-1", &idle("error"));
        let stands = chat.queue()["stands"].clone();
        chat.again(key, &stands);
        assert!(chat.rig.was_asked("session/prompt"), "given to the agent");
        chat.agent_ends();
        chat.rig.asked.clear();
        chat.again(key, &stands);
        let queue = chat.queue();
        assert_eq!(queue["prompts"][0]["state"], "unsure", "{what}: {queue}");
        assert!(!chat.rig.was_asked("session/prompt"), "{what}");
    }
}

#[test]
fn the_count_of_a_queue_that_stood_is_never_used_again() {
    let mut chat = Chat::running();
    chat.put("a");
    chat.rig.update("h-1", &idle("cancelled"));
    let first = chat.queue()["stands"].as_u64().unwrap();
    chat.ask("remove", "a");
    // Another queue of the chat, once nothing is left of that one.
    chat.turn();
    chat.put("b");
    let second = chat.queue()["stands"].as_u64().unwrap();
    assert!(second > first, "{second} after {first}");
    let mut chat = chat.restarted();
    let third = chat.queue()["stands"].as_u64().unwrap();
    assert!(third > second, "{third} after {second}, over a restart");
}

#[test]
fn a_message_written_while_the_queue_stands_goes_first_and_lets_it_go_on() {
    let mut chat = Chat::running();
    chat.put("b");
    chat.rig.update("h-1", &idle("cancelled"));
    let one = chat.write("n");
    let two = chat.write("m");
    assert_eq!(chat.answer(one).unwrap()["state"], "sending");
    assert_eq!(chat.answer(two).unwrap()["state"], "waiting");
    assert_eq!(chat.takes(), "n");
    assert_eq!(stops(&chat), 0, "the second stops nothing");
    assert_eq!(chat.keys(), ["b", "m"], "and waits its turn");
    // Made again, its answer lost, it changes nothing.
    chat.stop();
    chat.write("n");
    chat.rig.update("h-1", &idle("cancelled"));
    assert!(!chat.rig.was_asked("session/prompt"));
}

#[test]
fn a_message_written_while_the_stopped_turn_ends_goes_after_it() {
    let mut chat = Chat::running();
    chat.put("b");
    chat.stop();
    let req = chat.write("n");
    assert_eq!(chat.answer(req).unwrap()["state"], "waiting");
    chat.rig.update("h-1", &idle("cancelled"));
    assert_eq!(chat.takes(), "n");
    chat.rig.update("h-1", &idle("end_turn"));
    assert_eq!(chat.takes(), "b");
}

#[test]
fn a_message_written_over_a_queue_that_stands_does_not_stop_anothers_turn() {
    let mut chat = Chat::running();
    chat.put("b");
    chat.rig.update("h-1", &idle("cancelled"));
    // A client that speaks ACP alone starts a turn: the queue still stands.
    chat.turn();
    let req = chat.write("n");
    assert_eq!(chat.answer(req).unwrap()["state"], "waiting");
    assert_eq!(stops(&chat), 0);
    assert!(!chat.rig.was_asked("session/prompt"));
    assert_eq!(chat.keys(), ["n", "b"]);
    chat.rig.update("h-1", &idle("end_turn"));
    assert_eq!(chat.takes(), "n");
}

#[test]
fn an_agents_error_is_its_own_whatever_number_it_has() {
    for code in [-32003, -32800] {
        let mut chat = Chat::new();
        chat.put("a");
        chat.put("b");
        let asked = chat.rig.take("session/prompt");
        chat.rig.refuse(&asked, code, "payment required");
        let queue = chat.queue();
        assert_eq!(keys(&queue), ["a", "b"], "{code}: nothing is dropped");
        let error = json!({ "code": code, "message": "payment required" });
        assert_eq!(
            queue["held"],
            json!({ "reason": "error", "error": error }),
            "{code}"
        );
        assert!(!chat.rig.was_asked("session/prompt"));
    }
}

#[test]
fn now_goes_though_the_agent_answers_the_prompt_stopped_for_it_with_an_error() {
    for code in [-32800, -32603] {
        let mut chat = Chat::new();
        chat.put("a");
        let asked = chat.rig.take("session/prompt");
        chat.put("b");
        chat.ask("now", "b");
        assert_eq!(stops(&chat), 1);
        chat.rig.refuse(&asked, code, "cancelled");
        assert_eq!(chat.takes(), "b", "{code}");
        assert_eq!(chat.queue().get("held"), None);
        chat.rig.update("h-1", &idle("end_turn"));
        assert_eq!(chat.takes(), "a", "{code}: nor is the other lost");
    }
}

#[test]
fn a_clients_own_keys_reach_no_other_client() {
    let mut chat = Chat::running();
    let phone = chat.watcher();
    let meta = json!({ "phone.example/private": { "token": "s3cret" }, "ai.localix/turn": { "state": "running" }, "traceparent": "t" });
    let block = json!([{ "type": "text", "text": "a", "_meta": meta }]);
    chat.put_blocks("a", &block, &[]);
    let cut = json!([{ "type": "text", "text": "a", "_meta": { "traceparent": "t" } }]);
    assert_eq!(chat.told_whole(phone).unwrap()["prompts"][0]["prompt"], cut);
    assert_eq!(chat.queue()["prompts"][0]["prompt"], cut);
    let whole = chat.ask_as(phone, "get", "a");
    assert_eq!(chat.answer(whole).unwrap()["prompt"], cut);
    assert_eq!(chat.rig.queues.rows[0].prompt, cut);
}
