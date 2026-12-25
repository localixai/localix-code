//! The queue's races, each held at its narrowest: the store's answer is what the test holds back
//! to let something come in between.

use serde_json::{Value, json};

use crate::kit::{Chat, idle};
use crate::rig::Rig;

#[test]
fn a_put_that_comes_as_the_turn_ends_goes_whichever_is_first() {
    // The turn ends while the put is being kept.
    let mut chat = Chat::running();
    chat.rig.store_held = Some(Vec::new());
    chat.put("a");
    chat.rig.update("h-1", &idle("end_turn"));
    assert!(!chat.rig.was_asked("session/prompt"));
    chat.rig.release_store();
    assert_eq!(chat.takes(), "a");
    // And the other way round.
    chat.rig.update("h-1", &idle("end_turn"));
    chat.put("b");
    assert_eq!(chat.takes(), "b");
}

#[test]
fn a_put_made_again_adds_nothing_before_and_after_it_went() {
    let mut chat = Chat::running();
    chat.put("a");
    // The answer was lost: another connection of the same client puts it again.
    let me = chat.me;
    chat.rig.close(me);
    chat.me = chat.watcher();
    let again = chat.put("a");
    assert_eq!(chat.answer(again).unwrap()["state"], "waiting");
    assert_eq!(chat.keys(), ["a"]);
    chat.rig.update("h-1", &idle("end_turn"));
    let again = chat.put("a");
    assert_eq!(chat.answer(again).unwrap()["state"], "sending");
    assert_eq!(chat.takes(), "a");
    let again = chat.put("a");
    assert_eq!(chat.answer(again).unwrap()["state"], "sent");
    chat.rig.update("h-1", &idle("end_turn"));
    assert!(!chat.rig.was_asked("session/prompt"), "never twice");
    // Both asked at once, the first not kept yet.
    chat.rig.store_held = Some(Vec::new());
    let (one, two) = (chat.put("b"), chat.put("b"));
    chat.rig.release_store();
    assert_eq!(chat.answer(one), chat.answer(two));
    assert_eq!(chat.takes(), "b");
}

#[test]
fn one_key_goes_once_whether_the_queue_or_session_prompt_sends_it() {
    let mut chat = Chat::running();
    chat.put("a");
    let prompt = json!({ "sessionId": chat.id, "prompt": [{ "type": "text", "text": "a" }], "idempotencyKey": "a" });
    let (me, params) = (chat.me, prompt);
    chat.rig.request(me, "session/prompt", params);
    assert_eq!(chat.takes(), "a");
    chat.rig.update("h-1", &idle("end_turn"));
    assert!(!chat.rig.was_asked("session/prompt"), "the agent has it");
    assert_eq!(chat.keys(), Vec::<String>::new());
}

#[test]
fn a_remove_that_comes_before_the_hand_over_wins_and_after_it_says_so() {
    let mut chat = Chat::running();
    chat.put("a");
    // Marked as on its way, but not yet with the agent.
    chat.rig.store_held = Some(Vec::new());
    chat.rig.update("h-1", &idle("end_turn"));
    let early = chat.ask("remove", "a");
    chat.rig.release_store();
    assert_eq!(chat.answer(early).unwrap()["removed"], true);
    assert!(!chat.rig.was_asked("session/prompt"));
    let put = chat.put("b");
    assert_eq!(chat.answer(put).unwrap()["state"], "sending");
    let late = chat.ask("remove", "b");
    let said = json!({ "removed": false, "state": "sending" });
    assert_eq!(chat.answer(late).unwrap(), said);
    assert_eq!(chat.takes(), "b");
    let later = chat.ask("remove", "b");
    let said = json!({ "removed": false, "state": "sent" });
    assert_eq!(chat.answer(later).unwrap(), said);
    // Asked again after its answer was lost, it says it was taken out.
    let again = chat.ask("remove", "a");
    let said = json!({ "removed": false, "state": "removed" });
    assert_eq!(chat.answer(again).unwrap(), said);
}

#[test]
fn an_edit_that_comes_before_the_hand_over_wins_and_after_it_is_refused() {
    let mut chat = Chat::running();
    chat.put("a");
    chat.rig.store_held = Some(Vec::new());
    chat.rig.update("h-1", &idle("end_turn"));
    let early = chat.put_instead("a2", &["a"]);
    chat.rig.release_store();
    assert_eq!(chat.answer(early).unwrap()["state"], "waiting");
    let asked = chat.rig.take("session/prompt");
    assert_eq!(asked.params["idempotencyKey"], "a2");
    let late = chat.put_instead("a3", &["a2"]);
    assert_eq!(chat.answer(late), Some(json!(-32602)));
    assert_eq!(chat.keys(), ["a2"]);
}

#[test]
fn two_clients_edit_one_prompt_and_one_of_them_is_told_no() {
    let mut chat = Chat::running();
    let phone = chat.watcher();
    chat.put("a");
    chat.rig.store_held = Some(Vec::new());
    let mine = chat.put_instead("mine", &["a"]);
    let theirs = chat.put_as(
        phone,
        ("theirs", &json!([{ "type": "text", "text": "x" }])),
        &["a"],
    );
    let gone = chat.ask_as(phone, "remove", "a");
    chat.rig.release_store();
    assert_eq!(chat.answer(mine).unwrap()["state"], "waiting");
    assert_eq!(chat.answer(theirs), Some(json!(-32602)));
    assert_eq!(chat.answer(gone).unwrap()["removed"], false);
    assert_eq!(chat.told(phone).unwrap(), ["mine"]);
    let me = chat.me;
    assert_eq!(chat.told(me).unwrap(), ["mine"], "both see the one queue");
}

#[test]
fn now_goes_first_and_its_stop_does_not_hold_the_queue() {
    let mut chat = Chat::running();
    for key in ["a", "b", "c"] {
        chat.put(key);
    }
    let req = chat.ask("now", "c");
    assert_eq!(chat.answer(req).unwrap()["state"], "waiting");
    assert_eq!(chat.keys(), ["c", "a", "b"]);
    assert_eq!(chat.rig.notified.last().unwrap().0, "session/cancel");
    chat.rig.update("h-1", &idle("cancelled"));
    assert_eq!(chat.takes(), "c");
    chat.rig.update("h-1", &idle("end_turn"));
    assert_eq!(chat.takes(), "a", "the rest goes on");
}

#[test]
fn now_during_a_turn_that_ends_by_itself_stops_no_turn_after_it() {
    let mut chat = Chat::running();
    chat.put("a");
    chat.put("b");
    chat.rig.store_held = Some(Vec::new());
    chat.ask("now", "b");
    chat.rig.update("h-1", &idle("end_turn"));
    chat.rig.release_store();
    assert_eq!(chat.takes(), "b");
    let stops = (chat.rig.notified.iter()).filter(|(method, _)| *method == "session/cancel");
    assert_eq!(stops.count(), 0, "there was none left to stop");
    chat.rig.update("h-1", &idle("end_turn"));
    assert_eq!(chat.takes(), "a");
}

#[test]
fn a_stop_as_the_turn_ends_by_itself_still_holds_the_queue() {
    // Said just before the end: the turn reports no stop, and the queue stands all the same.
    let mut chat = Chat::running();
    chat.put("a");
    chat.stop();
    chat.rig.update("h-1", &idle("end_turn"));
    assert!(!chat.rig.was_asked("session/prompt"));
    assert_eq!(chat.queue()["held"]["reason"], "cancelled");
    // Said just after it, while the next is being marked: it is not sent.
    chat.resume();
    assert_eq!(chat.takes(), "a");
    chat.put("b");
    chat.rig.store_held = Some(Vec::new());
    chat.rig.update("h-1", &idle("end_turn"));
    chat.stop();
    chat.rig.release_store();
    assert!(!chat.rig.was_asked("session/prompt"));
    let queue = chat.queue();
    assert_eq!(queue["held"]["reason"], "cancelled");
    assert_eq!(queue["prompts"][0]["state"], "waiting");
    assert!(!chat.rig.queues.rows[0].going, "nor marked as on its way");
}

#[test]
fn a_stop_with_nothing_waiting_holds_what_is_put_before_the_turn_ends_and_nothing_later() {
    let mut chat = Chat::running();
    chat.stop();
    chat.put("a");
    chat.rig.update("h-1", &idle("cancelled"));
    assert_eq!(chat.queue()["held"]["reason"], "cancelled");
    chat.resume();
    assert_eq!(chat.takes(), "a");
    chat.stop();
    chat.rig.update("h-1", &idle("cancelled"));
    let req = chat.put("b");
    assert_eq!(chat.answer(req).unwrap()["state"], "sending");
}

#[test]
fn the_last_word_counts_between_a_stop_and_now() {
    let mut chat = Chat::running();
    chat.put("a");
    chat.ask("now", "a");
    chat.stop();
    chat.rig.update("h-1", &idle("cancelled"));
    assert!(!chat.rig.was_asked("session/prompt"), "stopped after now");
    chat.ask("now", "a");
    assert_eq!(chat.takes(), "a", "now after the stop");
}

#[test]
fn a_watcher_is_told_nothing_when_nothing_changed() {
    let mut chat = Chat::running();
    let me = chat.me;
    chat.rig.drain(me);
    chat.stop();
    chat.rig.update("h-1", &idle("cancelled"));
    chat.resume();
    chat.ask("remove", "none");
    assert_eq!(chat.told_whole(me), None::<Value>);
    let got = chat.rig.drain(me);
    assert_eq!(Rig::answers(&got).len(), 2);
}
