//! A task deleted and a task's chat given or taken off (`work/delete`, `work/update`; S1, D5):
//! a deletion at the revision read, once per operation, told as `work/deleted` to the clients
//! that may read the project and given by `since` to one that was away; the chat it held free for
//! another task; refused to a device without `sessions.delete`. A chat given by an update follows
//! the create's rules; taken off, the task keeps everything else.

use localixd_contracts::access::{Capability, Decision};
use localixd_contracts::ids::{HarnessId, SessionId};
use localixd_contracts::store::SessionRecord;
use localixd_core::ConnId;
use serde_json::{Value, json};

use crate::kit::{call, create, device};
use crate::rig::{CWD, Got, Rig};

fn session(rig: &mut Rig, id: &str, cwd: &str) {
    let record = SessionRecord {
        id: SessionId::new(id.to_owned()),
        harness: HarnessId::try_from("fake".to_owned()).unwrap(),
        harness_session: format!("h-{id}"),
        cwd: cwd.to_owned(),
        title: None,
        kept: true,
        origin: localixd_contracts::meta::SessionOrigin::Made,
        listed: localixd_contracts::store::Listed::default(),
    };
    rig.records.insert(id.to_owned(), record);
}

fn delete(rig: &mut Rig, conn: ConnId, op: &str, task: &Value) -> Result<Value, (i32, Value)> {
    let params =
        json!({ "operationId": op, "workId": task["workId"], "revision": task["revision"] });
    call(rig, conn, "_ai.localix/work/delete", params)
}

fn update(rig: &mut Rig, conn: ConnId, params: Value) -> Result<Value, (i32, Value)> {
    call(rig, conn, "_ai.localix/work/update", params).map(|kept| kept["work"].clone())
}

/// What `work/deleted` told `conn`.
fn told_gone(rig: &mut Rig, conn: ConnId) -> Vec<Value> {
    rig.drain(conn)
        .into_iter()
        .filter_map(|got| match got {
            Got::Note("_ai.localix/work/deleted", note) => Some(note["deleted"].clone()),
            Got::Answer(..) | Got::Note(..) | Got::Ask(..) | Got::Withdraw(_) => None,
        })
        .collect()
}

#[test]
fn a_deleted_task_is_gone_told_given_by_since_and_done_once() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    let phone = rig.client_with(device("phone", None));
    let task = create(&mut rig, desk, "a", "Review").unwrap();
    let start = call(
        &mut rig,
        phone,
        "_ai.localix/work/list",
        json!({ "root": CWD }),
    )
    .unwrap();
    told_gone(&mut rig, phone);

    let gone = delete(&mut rig, desk, "d", &task).unwrap();
    let deleted = &gone["deleted"];
    assert_eq!(deleted["workId"], task["workId"]);
    assert_eq!(deleted["root"], CWD);
    assert_eq!(deleted["revision"], 2, "one past its last");
    assert_eq!(told_gone(&mut rig, phone), vec![deleted.clone()]);

    let get = call(
        &mut rig,
        phone,
        "_ai.localix/work/get",
        json!({ "workId": task["workId"] }),
    );
    assert_eq!(get.unwrap_err().0, -32602);
    let listed = call(
        &mut rig,
        phone,
        "_ai.localix/work/list",
        json!({ "root": CWD }),
    )
    .unwrap();
    assert_eq!(listed["work"], json!([]));
    let since = json!({ "cursor": start["cursor"] });
    let since = call(&mut rig, phone, "_ai.localix/work/since", since).unwrap();
    assert_eq!(since["deleted"], json!([deleted]), "{since}");
    assert!(
        since["work"].as_array().unwrap().is_empty(),
        "made then deleted: only gone"
    );

    assert_eq!(
        delete(&mut rig, desk, "d", &task).unwrap(),
        gone,
        "sent again: as the first time"
    );
    assert!(told_gone(&mut rig, phone).is_empty(), "and told to no one");
    let (code, _) = delete(&mut rig, desk, "d2", &task).unwrap_err();
    assert_eq!(code, -32602, "a new operation finds no such task");
}

#[test]
fn a_delete_at_an_old_revision_or_without_sessions_delete_is_refused() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    let mut viewer = device("viewer", None);
    viewer.decisions = viewer
        .decisions
        .with(Capability::SessionsDelete, Decision::Deny);
    let viewer = rig.client_with(viewer);
    let task = create(&mut rig, desk, "a", "Review").unwrap();
    let rename =
        json!({ "operationId": "r", "workId": task["workId"], "revision": 1, "title": "B" });
    update(&mut rig, desk, rename).unwrap();
    let (code, data) = delete(&mut rig, desk, "d", &task).unwrap_err();
    assert_eq!(code, -32013, "read at revision 1, now 2");
    assert_eq!(data["work"]["title"], "B");
    let now = json!({ "workId": task["workId"], "revision": 2 });
    let (code, data) = delete(&mut rig, viewer, "v", &now).unwrap_err();
    assert_eq!(code, -32003, "{data}");
}

#[test]
fn a_chat_is_given_by_an_update_taken_off_and_freed_by_a_delete() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    session(&mut rig, "s-1", CWD);
    session(&mut rig, "s-far", "/elsewhere");
    let one = create(&mut rig, desk, "a", "One").unwrap();
    let two = create(&mut rig, desk, "b", "Two").unwrap();
    let give = |op: &str, task: &Value, chat: &str| json!({ "operationId": op, "workId": task["workId"], "revision": task["revision"], "sessionId": chat });
    let one = update(&mut rig, desk, give("g1", &one, "s-1")).unwrap();
    assert_eq!(one["sessionId"], "s-1");
    assert_eq!(one["revision"], 2);
    let (code, _) = update(&mut rig, desk, give("g2", &two, "s-1")).unwrap_err();
    assert_eq!(code, -32602, "another task's chat");
    let (code, _) = update(&mut rig, desk, give("g3", &two, "s-far")).unwrap_err();
    assert_eq!(code, -32602, "a chat in another folder");
    let (code, _) = update(&mut rig, desk, give("g4", &two, "s-none")).unwrap_err();
    assert_eq!(code, -32602, "no such chat");

    let both = json!({ "operationId": "x", "workId": one["workId"], "revision": 2,
        "sessionId": "s-1", "detachChat": true });
    assert_eq!(update(&mut rig, desk, both).unwrap_err().0, -32602);
    let off =
        json!({ "operationId": "o", "workId": one["workId"], "revision": 2, "detachChat": true });
    let off = update(&mut rig, desk, off).unwrap();
    assert!(off.get("sessionId").is_none(), "{off}");
    assert_eq!(
        (off["title"].clone(), off["revision"].clone()),
        (json!("One"), json!(3))
    );
    let one = update(&mut rig, desk, give("g5", &off, "s-1")).unwrap();
    delete(&mut rig, desk, "d", &one).unwrap();
    let two = update(&mut rig, desk, give("g6", &two, "s-1")).unwrap();
    assert_eq!(two["sessionId"], "s-1", "a deleted task's chat is free");
}
