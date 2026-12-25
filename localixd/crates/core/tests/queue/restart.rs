//! The queue over a daemon started again: nothing is lost, nothing goes by itself, and a prompt
//! that was on its way says so.

use serde_json::json;

use crate::kit::{Chat, idle};
use crate::rig::CWD;

#[test]
fn a_queue_stands_after_a_restart_and_goes_on_once_a_person_says_so() {
    let mut chat = Chat::running();
    chat.put("a");
    chat.put("b");
    let mut chat = chat.restarted();
    let queue = chat.queue();
    assert_eq!(queue["held"], json!({ "reason": "restarted" }));
    assert_eq!(queue["prompts"][0]["state"], "waiting");
    assert!(!chat.rig.was_asked("session/prompt"));
    chat.resume();
    assert_eq!(chat.takes(), "a");
    chat.rig.update("h-1", &idle("end_turn"));
    assert_eq!(chat.takes(), "b");
}

#[test]
fn a_prompt_on_its_way_as_the_daemon_stopped_is_unsure_and_goes_only_by_a_word_on_it() {
    let mut chat = Chat::new();
    chat.put("a");
    chat.put("b");
    assert!(chat.rig.was_asked("session/prompt"), "given, not yet taken");
    let mut chat = chat.restarted();
    let queue = chat.queue();
    assert_eq!(queue["prompts"][0]["state"], "unsure");
    assert_eq!(queue["prompts"][1]["state"], "waiting");
    // Another sent now lets the queue go on, and it stops before the unsure one.
    chat.ask("now", "b");
    assert_eq!(chat.takes(), "b");
    chat.rig.update("h-1", &idle("end_turn"));
    assert!(!chat.rig.was_asked("session/prompt"), "never twice unseen");
    let queue = chat.queue();
    assert_eq!(queue["prompts"][0]["state"], "unsure");
    assert_eq!(queue["held"], json!({ "reason": "restarted" }));
    chat.resume();
    assert_eq!(chat.takes(), "a", "nor lost");
}

#[test]
fn the_daemon_stops_between_the_mark_and_the_agent() {
    // The mark is in the store, and the daemon stopped before it knew: it may not have gone.
    let mut chat = Chat::running();
    chat.put("a");
    chat.rig.store_held = Some(Vec::new());
    chat.rig.update("h-1", &idle("end_turn"));
    let held = chat.rig.store_held.take().unwrap();
    for (_, call) in held {
        chat.rig.store(call);
    }
    assert!(!chat.rig.was_asked("session/prompt"));
    let mut chat = chat.restarted();
    assert_eq!(chat.queue()["prompts"][0]["state"], "unsure");
}

#[test]
fn a_key_spent_before_a_restart_stays_spent() {
    let mut chat = Chat::new();
    chat.put("a");
    assert_eq!(chat.takes(), "a");
    chat.put("b");
    chat.ask("remove", "b");
    let mut chat = chat.restarted();
    for (key, state) in [("a", "sent"), ("b", "removed")] {
        let again = chat.put(key);
        assert_eq!(chat.answer(again).unwrap()["state"], state);
    }
    assert!(!chat.rig.was_asked("session/prompt"));
    assert_eq!(chat.keys(), Vec::<String>::new());
}

#[test]
fn a_daemon_whose_program_was_replaced_sees_every_queue_through_and_then_ends() {
    let mut chat = Chat::running();
    chat.put("a");
    chat.rig.feed(localixd_core::Input::Retire);
    // Another chat is not kept waiting by the turn of this one.
    let (first, me) = (chat.id.clone(), chat.me);
    chat.id = chat.rig.new_session(me, "h-2");
    let now = chat.put("now");
    assert_eq!(chat.answer(now).unwrap()["state"], "sending");
    let asked = chat.rig.take("session/prompt");
    assert_eq!(asked.params["sessionId"], "h-2");
    chat.took(&asked);
    chat.rig.update("h-2", &idle("end_turn"));
    chat.id = first;
    chat.rig.store_held = Some(Vec::new());
    chat.rig.update("h-1", &idle("end_turn"));
    assert_eq!(chat.rig.stops, 0, "the next is being marked");
    chat.rig.release_store();
    assert_eq!(chat.takes(), "a");
    assert_eq!(chat.rig.stops, 0, "its turn runs");
    chat.rig.update("h-1", &idle("end_turn"));
    chat.rig.release_store();
    assert_eq!(chat.rig.stops, 1, "then it ends");
    assert!(chat.rig.queues.rows.is_empty(), "nothing is left to stand");
}

#[test]
fn a_daemon_asked_to_restart_sends_no_more_of_the_queue_and_keeps_what_is_put() {
    let mut chat = Chat::running();
    chat.rig.core = chat.rig.core.with_restart(localixd_core::Restart::Replaces);
    chat.put("a");
    let me = chat.me;
    chat.rig
        .request(me, "_ai.localix/daemon/restart", json!({}));
    let put = chat.put("b");
    assert_eq!(chat.answer(put).unwrap()["state"], "waiting");
    assert_eq!(chat.rig.stops, 0, "a turn runs");
    chat.rig.update("h-1", &idle("end_turn"));
    assert!(!chat.rig.was_asked("session/prompt"));
    let kept: Vec<bool> = chat.rig.queues.rows.iter().map(|row| row.going).collect();
    assert_eq!(kept, [false, false], "both kept, neither unsure");
}

#[test]
fn a_prompt_moved_after_it_came_back_keeps_its_last_place_over_a_restart() {
    let mut chat = Chat::new();
    chat.rig.store_held = Some(Vec::new());
    for key in ["a", "b"] {
        chat.put(key);
    }
    // `a` was marked and comes back for `b`, then is moved before it.
    chat.ask("now", "b");
    chat.ask("now", "a");
    chat.stop();
    chat.rig.release_store();
    chat.put("c");
    assert_eq!(chat.keys(), ["a", "b", "c"]);
    assert_eq!(chat.restarted().keys(), ["a", "b", "c"]);
}

#[test]
fn the_first_message_of_a_chat_cut_off_by_a_restart_goes_to_it_made_anew() {
    let mut chat = Chat::new();
    chat.put("a");
    let mut chat = chat.started_again();
    let params = json!({ "sessionId": chat.id, "cwd": CWD, "mcpServers": [] });
    let opened = chat.rig.request(chat.me, "session/resume", params);
    // An agent keeps no chat it never took a message of: it is made again there.
    let gone = chat.rig.take("session/resume");
    chat.rig.refuse(&gone, -32002, "no such session");
    let made = chat.rig.take("session/new");
    let answer = json!({ "sessionId": "h-2", "configOptions": [] });
    chat.rig.answer(&made, answer);
    let queue = &chat.answer(opened).unwrap()["_meta"]["ai.localix/queue"];
    assert_eq!(queue["prompts"][0]["state"], "unsure");
    assert_eq!(queue["held"], json!({ "reason": "restarted" }));
    chat.resume();
    let asked = chat.rig.take("session/prompt");
    assert_eq!(asked.params["idempotencyKey"], "a");
    assert_eq!(asked.params["sessionId"], "h-2");
}
