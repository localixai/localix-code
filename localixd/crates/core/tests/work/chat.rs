//! A task's chat (S1): tied only to one of the daemon's sessions, in the task's root, in a
//! harness the device may list there; one task's at most; and shown in a task only to a device
//! that may list its harness, the task itself still shown without it.

use localixd_contracts::ids::{HarnessId, SessionId};
use localixd_contracts::store::SessionRecord;
use serde_json::{Value, json};

use crate::kit::{call, device, told};
use crate::rig::{CWD, Rig};

/// A session the store knows, of `harness`, in `cwd`.
fn session(rig: &mut Rig, id: &str, harness: &str, cwd: &str) {
    let record = SessionRecord {
        id: SessionId::new(id.to_owned()),
        harness: HarnessId::try_from(harness.to_owned()).unwrap(),
        harness_session: format!("h-{id}"),
        cwd: cwd.to_owned(),
        title: None,
        kept: true,
        origin: localixd_contracts::meta::SessionOrigin::Made,
        listed: localixd_contracts::store::Listed::default(),
    };
    rig.records.insert(id.to_owned(), record);
}

fn with_chat(op: &str, chat: &str) -> Value {
    json!({ "operationId": op, "root": CWD, "title": "With a chat", "sessionId": chat })
}

/// A device of the owner's grant on the harnesses named.
fn only(name: &str, harnesses: &[&str]) -> localixd_contracts::access::DeviceGrant {
    let mut grant = device(name, None);
    let ids = harnesses
        .iter()
        .map(|h| HarnessId::try_from((*h).to_owned()).unwrap());
    grant.harnesses = Some(ids.collect());
    grant
}

#[test]
fn a_chat_the_store_does_not_know_or_in_another_folder_is_refused() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    let (code, _) = call(
        &mut rig,
        desk,
        "_ai.localix/work/create",
        with_chat("a", "s-none"),
    )
    .unwrap_err();
    assert_eq!(code, -32602);
    session(&mut rig, "s-far", "fake", "/elsewhere");
    let (code, _) = call(
        &mut rig,
        desk,
        "_ai.localix/work/create",
        with_chat("b", "s-far"),
    )
    .unwrap_err();
    assert_eq!(code, -32602);
    session(&mut rig, "s-in", "fake", &format!("{CWD}/sub"));
    let made = call(
        &mut rig,
        desk,
        "_ai.localix/work/create",
        with_chat("c", "s-in"),
    )
    .unwrap();
    assert_eq!(
        made["work"]["sessionId"], "s-in",
        "a folder under the root is the root's"
    );
}

#[test]
fn one_chat_is_one_tasks_at_most() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    session(&mut rig, "s-1", "fake", CWD);
    call(
        &mut rig,
        desk,
        "_ai.localix/work/create",
        with_chat("a", "s-1"),
    )
    .unwrap();
    let (code, _) = call(
        &mut rig,
        desk,
        "_ai.localix/work/create",
        with_chat("b", "s-1"),
    )
    .unwrap_err();
    assert_eq!(code, -32602);
}

#[test]
fn a_device_may_tie_and_see_only_a_chat_of_a_harness_it_may_list() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    let phone = rig.client_with(only("phone", &["other"]));
    session(&mut rig, "s-1", "fake", CWD);
    let (code, _) = call(
        &mut rig,
        phone,
        "_ai.localix/work/create",
        with_chat("a", "s-1"),
    )
    .unwrap_err();
    assert_eq!(code, -32003, "it may not tie a chat it may not read");
    let made = call(
        &mut rig,
        desk,
        "_ai.localix/work/create",
        with_chat("b", "s-1"),
    )
    .unwrap();
    let id = made["work"]["workId"].clone();
    let heard = told(&mut rig, phone);
    assert_eq!(heard.len(), 1, "it hears of the task");
    assert!(heard[0].get("sessionId").is_none(), "but not of its chat");
    let got = call(
        &mut rig,
        phone,
        "_ai.localix/work/get",
        json!({ "workId": id }),
    )
    .unwrap();
    assert!(got["work"].get("sessionId").is_none());
    assert_eq!(got["work"]["title"], "With a chat");
    let page = call(
        &mut rig,
        phone,
        "_ai.localix/work/list",
        json!({ "root": CWD }),
    )
    .unwrap();
    assert!(page["work"][0].get("sessionId").is_none());
    let mine = call(
        &mut rig,
        desk,
        "_ai.localix/work/get",
        json!({ "workId": id }),
    )
    .unwrap();
    assert_eq!(mine["work"]["sessionId"], "s-1");
}
