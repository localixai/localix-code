//! The queue when something fails under it: the agent's process ends with a prompt unanswered, its
//! session still opens, the store does not keep a change, another client's prompt has no answer.

use localixd_core::Input;
use serde_json::json;

use crate::kit::{Chat, idle, keys};
use crate::rig::{CWD, Rig};

#[test]
fn a_prompt_stopped_while_its_session_still_opens_is_not_given_to_the_agent() {
    let mut chat = Chat::new();
    chat.put("a");
    chat.takes();
    chat.put("b");
    let mut chat = chat.restarted();
    // Its agent's process is gone, so the prompt waits for the session to open again.
    chat.agent_ends();
    chat.resume();
    let opening = chat.rig.take("session/resume");
    chat.stop();
    chat.rig.answer(&opening, json!({ "configOptions": [] }));
    assert!(!chat.rig.was_asked("session/prompt"));
    let queue = chat.queue();
    assert_eq!(queue["held"], json!({ "reason": "cancelled" }));
    assert_eq!(keys(&queue), ["b"]);
    chat.resume();
    assert_eq!(chat.takes(), "b");
}

#[test]
fn an_agent_that_ends_with_a_prompt_unanswered_leaves_it_unsure_unless_it_said_the_message() {
    let mut chat = Chat::new();
    chat.put("a");
    chat.agent_ends();
    let queue = chat.queue();
    assert_eq!(queue["prompts"][0]["state"], "unsure", "{queue}");
    assert_eq!(queue["held"]["reason"], "error");
    let mut chat = Chat::new();
    chat.put("a");
    chat.put("b");
    let echo = json!({ "sessionUpdate": "user_message", "messageId": "m-9", "content": [{ "type": "text", "text": "a" }] });
    chat.rig.update("h-1", &echo);
    chat.agent_ends();
    let queue = chat.queue();
    assert_eq!(keys(&queue), ["b"], "a was taken");
    assert_eq!(queue["held"]["reason"], "error", "and its turn failed");
}

#[test]
fn a_change_the_store_does_not_keep_is_refused_and_changes_nothing() {
    let mut chat = Chat::running();
    chat.put("a");
    chat.rig.store_held = Some(Vec::new());
    let (put, gone) = (chat.put("b"), chat.ask("remove", "a"));
    let fail = |chat: &mut Chat| {
        for (ask, _) in chat.rig.store_held.replace(Vec::new()).unwrap() {
            let failed = localixd_core::StoreAnswer::Failed("the disk is full".into());
            chat.rig.feed(Input::Store(ask, failed));
        }
    };
    fail(&mut chat);
    fail(&mut chat);
    assert_eq!(chat.answer(put), Some(json!(-32603)));
    assert_eq!(chat.answer(gone), Some(json!(-32603)));
    // Nor is a prompt sent that could not be marked first.
    chat.rig.update("h-1", &idle("end_turn"));
    fail(&mut chat);
    assert!(!chat.rig.was_asked("session/prompt"));
    chat.rig.store_held = None;
    assert_eq!(chat.queue()["held"]["reason"], "error");
    assert_eq!(chat.keys(), ["a"]);
}

#[test]
fn a_word_to_go_on_said_before_the_agent_ended_does_not_send_the_unsure_prompt_again() {
    let mut chat = Chat::new();
    chat.put("a");
    chat.rig.take("session/prompt");
    chat.rig.store_held = Some(Vec::new());
    // The resume waits for this put's write; the agent ends meanwhile, with `a` unanswered.
    chat.put("b");
    chat.resume();
    chat.agent_ends();
    chat.rig.release_store();
    assert!(!chat.rig.was_asked("session/prompt"));
    assert_eq!(chat.queue()["prompts"][0]["state"], "unsure");
    chat.resume();
    if chat.rig.was_asked("session/resume") {
        let opening = chat.rig.take("session/resume");
        chat.rig.answer(&opening, json!({ "configOptions": [] }));
    }
    assert_eq!(chat.takes(), "a", "said after it, it counts");
}

#[test]
fn a_client_of_acp_alone_with_a_prompt_unanswered_is_waited_for() {
    let mut chat = Chat::running();
    let prompt = json!({ "sessionId": chat.id, "prompt": [{ "type": "text", "text": "steer" }] });
    let me = chat.me;
    chat.rig.request(me, "session/prompt", prompt);
    let steer = chat.rig.take("session/prompt");
    chat.put("a");
    chat.rig.update("h-1", &idle("end_turn"));
    assert!(
        !chat.rig.was_asked("session/prompt"),
        "its turn comes first"
    );
    chat.took(&steer);
    chat.rig.update("h-1", &idle("end_turn"));
    assert_eq!(chat.takes(), "a");
}

#[test]
fn past_64_calls_waiting_for_one_write_the_next_is_refused_and_the_rest_are_answered() {
    let mut chat = Chat::running();
    chat.put("z");
    chat.rig.store_held = Some(Vec::new());
    // The first waits for its write, and 64 behind it.
    let asked: Vec<_> = (0..65).map(|_| chat.put("a")).collect();
    let over = chat.ask("remove", "a");
    assert_eq!(chat.answer(over), Some(json!(-32603)));
    chat.rig.release_store();
    for req in asked {
        assert_eq!(chat.answer(req).unwrap()["state"], "waiting");
    }
    assert_eq!(chat.keys(), ["z", "a"]);
}

#[test]
fn a_chat_opened_while_its_queue_runs_it_in_a_new_process_does_not_cut_the_turn() {
    let mut chat = Chat::new();
    chat.put("a");
    assert_eq!(chat.takes(), "a");
    chat.rig.update("h-1", &idle("end_turn"));
    let me = chat.me;
    chat.rig.close(me);
    // The agent's process ended between two turns: the next prompt opens the chat there again,
    // with nobody to ask for its history.
    chat.agent_ends();
    chat.me = chat.rig.client();
    chat.put("b");
    let opening = chat.rig.take("session/resume");
    assert_eq!(opening.params.get("replayFrom"), None);
    chat.rig.answer(&opening, json!({ "configOptions": [] }));
    assert_eq!(chat.takes(), "b");
    chat.put("c");
    // A phone opens the chat meanwhile. The agent is not asked for the history while a turn runs:
    // one of ACP v1 would have to end the turn to give it (D6). The phone is given what is here.
    let phone = chat.rig.client();
    let params = json!({ "sessionId": chat.id, "cwd": CWD, "mcpServers": [],
        "replayFrom": { "type": "_ai.localix/page", "turns": 6 } });
    let opened = chat.rig.request(phone, "session/resume", params);
    assert!(!chat.rig.was_asked("session/resume"));
    let got = chat.rig.drain(phone);
    let answer = Rig::answer_to(&got, opened).unwrap();
    let page = &answer["_meta"]["ai.localix/page"];
    assert_eq!(page["complete"], false, "not said to be all of it");
    let kinds: Vec<_> = (page["updates"].as_array().unwrap().iter())
        .map(|note| note["update"]["sessionUpdate"].clone())
        .collect();
    assert_eq!(kinds, ["user_message", "state_update"], "the turn so far");
    // The turn goes on for both, and only its end sends the next.
    assert!(!chat.rig.was_asked("session/prompt"));
    chat.rig.update("h-1", &idle("end_turn"));
    assert_eq!(chat.takes(), "c");
}
