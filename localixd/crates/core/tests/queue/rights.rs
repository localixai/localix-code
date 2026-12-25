//! Who may change a queue, and that the device a prompt came from may still send it when its turn
//! comes (S1).

use localixd_contracts::access::{Capability, Decision, DeviceGrant};
use localixd_contracts::ids::DeviceId;
use localixd_core::Input;
use serde_json::json;

use crate::kit::{Chat, idle};

/// A phone of the owner's decisions, without some.
fn phone(without: &[Capability]) -> DeviceGrant {
    let owner = DeviceGrant::owner();
    let decisions = (without.iter()).fold(owner.decisions.clone(), |decisions, capability| {
        decisions.with(*capability, Decision::Deny)
    });
    DeviceGrant {
        device: DeviceId::try_from("web-3fa2c9d1".to_owned()).unwrap(),
        decisions,
        ..owner
    }
}

fn text(words: &str) -> serde_json::Value {
    json!([{ "type": "text", "text": words }])
}

#[test]
fn a_device_that_may_not_prompt_neither_changes_nor_reads_a_queue() {
    let mut chat = Chat::running();
    chat.put("a");
    let viewer = chat.rig.client_with(phone(&[Capability::SessionsPrompt]));
    chat.open(viewer);
    let put = chat.put_as(viewer, ("x", &text("x")), &[]);
    assert_eq!(chat.answer(put), Some(json!(-32003)));
    for what in ["get", "remove", "now"] {
        let req = chat.ask_as(viewer, what, "a");
        assert_eq!(chat.answer(req), Some(json!(-32003)), "{what}");
    }
    let params = json!({ "sessionId": chat.id });
    let resume = "_ai.localix/queue/resume";
    let req = chat.rig.request(viewer, resume, params);
    assert_eq!(chat.answer(req), Some(json!(-32003)), "resume");
    assert_eq!(chat.keys(), ["a"]);
}

#[test]
fn now_needs_the_right_to_stop_only_while_a_turn_runs() {
    let mut chat = Chat::running();
    let guest = chat.rig.client_with(phone(&[Capability::SessionsCancel]));
    chat.open(guest);
    chat.put("a");
    chat.put("b");
    let req = chat.ask_as(guest, "now", "b");
    assert_eq!(chat.answer(req), Some(json!(-32003)));
    assert_eq!(chat.keys(), ["a", "b"]);
    chat.rig.update("h-1", &idle("cancelled"));
    chat.ask_as(guest, "now", "b");
    assert_eq!(chat.takes(), "b");
}

#[test]
fn a_revoked_devices_prompts_leave_the_queue_and_the_log_says_so() {
    let mut chat = Chat::running();
    let theirs = chat.rig.client_with(phone(&[]));
    chat.open(theirs);
    chat.put_as(theirs, ("p", &text("p")), &[]);
    chat.put("a");
    chat.rig.close(theirs);
    chat.rig.feed(Input::Grants(vec![DeviceGrant::owner()]));
    assert_eq!(chat.keys(), ["a"]);
    let said = (chat.rig.logs.iter()).filter(|line| line.event == "queue.dropped");
    assert_eq!(said.count(), 1);
    assert!(
        chat.rig
            .queues
            .rows
            .iter()
            .all(|row| row.key.as_str() != "p")
    );
    chat.rig.update("h-1", &idle("end_turn"));
    assert_eq!(chat.takes(), "a");
}

#[test]
fn a_device_that_may_prompt_no_more_when_its_turn_comes_is_passed_over() {
    let elsewhere = DeviceGrant {
        folders: Some(vec!["/elsewhere".to_owned()]),
        ..phone(&[])
    };
    for less in [phone(&[Capability::SessionsPrompt]), elsewhere] {
        let mut chat = Chat::running();
        let theirs = chat.rig.client_with(phone(&[]));
        chat.open(theirs);
        chat.put_as(theirs, ("p", &text("p")), &[]);
        chat.put("a");
        chat.rig
            .feed(Input::Grants(vec![DeviceGrant::owner(), less]));
        assert_eq!(chat.keys(), ["p", "a"], "decided when it is to go");
        chat.rig.update("h-1", &idle("end_turn"));
        assert_eq!(chat.takes(), "a");
        let said = (chat.rig.logs.iter()).filter(|line| line.event == "queue.dropped");
        assert_eq!(said.count(), 1);
    }
}

#[test]
fn a_put_kept_as_its_device_was_revoked_does_not_stay() {
    let mut chat = Chat::running();
    let theirs = chat.rig.client_with(phone(&[]));
    chat.open(theirs);
    chat.rig.store_held = Some(Vec::new());
    chat.put_as(theirs, ("p", &text("p")), &[]);
    chat.rig.feed(Input::Grants(vec![DeviceGrant::owner()]));
    chat.rig.release_store();
    assert_eq!(chat.keys(), Vec::<String>::new());
    chat.rig.update("h-1", &idle("end_turn"));
    assert!(!chat.rig.was_asked("session/prompt"));
}
