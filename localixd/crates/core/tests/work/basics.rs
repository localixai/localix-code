//! The work as one client and another use it: made, read, heard, made again, changed at a
//! revision, refused where the device may not read, taken back when the store refuses.

use localixd_core::{Input, StoreAnswer};
use serde_json::json;

use crate::kit::{call, create, device, told};
use crate::rig::{CWD, Rig};

#[test]
fn a_task_made_by_one_client_is_read_and_heard_by_another_without_a_chat() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    let web = rig.client_with(device("web", None));
    let work = create(&mut rig, desk, "op-1", "Review the diff").unwrap();
    assert_eq!(work["revision"], 1);
    assert_eq!(work["root"], CWD);
    assert!(work.get("sessionId").is_none(), "a task needs no chat");
    assert_eq!(
        told(&mut rig, web),
        vec![work.clone()],
        "the other client hears it"
    );
    let listed = call(
        &mut rig,
        web,
        "_ai.localix/work/list",
        json!({ "root": CWD }),
    )
    .unwrap();
    assert_eq!(listed["projectId"], work["projectId"]);
    assert_eq!(listed["work"], json!([&work]));
    let by_id = json!({ "projectId": work["projectId"] });
    let again = call(&mut rig, web, "_ai.localix/work/list", by_id).unwrap();
    assert_eq!(again["work"], json!([&work]));
    let one = call(
        &mut rig,
        web,
        "_ai.localix/work/get",
        json!({ "workId": work["workId"] }),
    );
    assert_eq!(one.unwrap()["work"], work);
}

#[test]
fn the_same_operation_again_is_done_once_and_other_params_under_it_are_refused() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    let first = create(&mut rig, desk, "op-1", "Review").unwrap();
    let again = create(&mut rig, desk, "op-1", "Review").unwrap();
    assert_eq!(again, first, "answered as the first time");
    let listed = call(
        &mut rig,
        desk,
        "_ai.localix/work/list",
        json!({ "root": CWD }),
    )
    .unwrap();
    assert_eq!(listed["work"].as_array().unwrap().len(), 1, "made once");
    let (code, _) = create(&mut rig, desk, "op-1", "Something else").unwrap_err();
    assert_eq!(code, -32602);
    // Another device's operation of the same name is its own.
    let phone = rig.client_with(device("phone", None));
    let theirs = create(&mut rig, phone, "op-1", "Review").unwrap();
    assert_ne!(theirs["workId"], first["workId"]);
}

#[test]
fn a_change_at_a_stale_revision_is_refused_with_the_task_now_and_its_retry_answers_as_before() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    let web = rig.client_with(device("web", None));
    let work = create(&mut rig, desk, "op-1", "Review").unwrap();
    let rename = json!({ "operationId": "op-2", "workId": work["workId"], "revision": 1, "title": "Ship it" });
    let renamed = call(&mut rig, desk, "_ai.localix/work/update", rename.clone()).unwrap();
    assert_eq!(
        (
            renamed["work"]["revision"].clone(),
            renamed["work"]["title"].clone()
        ),
        (json!(2), json!("Ship it"))
    );
    let stale =
        json!({ "operationId": "op-9", "workId": work["workId"], "revision": 1, "archived": true });
    let (code, data) = call(&mut rig, web, "_ai.localix/work/update", stale).unwrap_err();
    assert_eq!(code, -32013);
    assert_eq!(data["work"], renamed["work"], "the task as it is now");
    let archive =
        json!({ "operationId": "op-3", "workId": work["workId"], "revision": 2, "archived": true });
    let archived = call(&mut rig, desk, "_ai.localix/work/update", archive).unwrap();
    assert!(archived["work"]["archivedAt"].is_string());
    // The rename's answer was lost: sent again, it is answered as it was, past the archive.
    let retried = call(&mut rig, desk, "_ai.localix/work/update", rename).unwrap();
    assert_eq!(retried, renamed);
    let open = call(
        &mut rig,
        desk,
        "_ai.localix/work/list",
        json!({ "root": CWD }),
    )
    .unwrap();
    assert_eq!(open["work"], json!([]), "an archived task is listed apart");
    let shelf = json!({ "root": CWD, "archived": true });
    let archived_list = call(&mut rig, desk, "_ai.localix/work/list", shelf).unwrap();
    assert_eq!(archived_list["work"].as_array().unwrap().len(), 1);
}

#[test]
fn a_device_that_may_not_read_the_project_neither_reads_nor_hears_its_tasks() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    let other = rig.client_with(device("other", Some(&["/elsewhere"])));
    let work = create(&mut rig, desk, "op-1", "Secret title").unwrap();
    assert!(told(&mut rig, other).is_empty(), "nothing told");
    let by_id = json!({ "projectId": work["projectId"] });
    let (code, _) = call(&mut rig, other, "_ai.localix/work/list", by_id).unwrap_err();
    assert_eq!(code, -32003);
    let get = json!({ "workId": work["workId"] });
    let (code, data) = call(&mut rig, other, "_ai.localix/work/get", get).unwrap_err();
    assert_eq!(
        code, -32602,
        "a task it may not read is one that does not exist"
    );
    assert!(
        !data.to_string().contains("Secret"),
        "its title is never shown: {data}"
    );
    let rename =
        json!({ "operationId": "x", "workId": work["workId"], "revision": 1, "title": "Mine" });
    let (code, _) = call(&mut rig, other, "_ai.localix/work/update", rename).unwrap_err();
    assert_eq!(code, -32602);
    let made = json!({ "operationId": "y", "root": CWD, "title": "Here" });
    let (code, _) = call(&mut rig, other, "_ai.localix/work/create", made).unwrap_err();
    assert_eq!(code, -32003, "nor makes one there");
}

#[test]
fn a_change_the_store_refuses_is_taken_back_answered_as_failed_and_told_to_no_one() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    let web = rig.client_with(device("web", None));
    rig.store_held = Some(Vec::new());
    let params = json!({ "operationId": "op-1", "root": CWD, "title": "Review" });
    let req = rig.request(desk, "_ai.localix/work/create", params);
    let held = rig.store_held.take().unwrap();
    assert_eq!(held.len(), 1, "one write, its receipt with it");
    for (ask, _) in held {
        rig.feed(Input::Store(
            ask,
            StoreAnswer::Failed("disk full".to_owned()),
        ));
    }
    assert_eq!(Rig::answer_to(&rig.drain(desk), req), Err(-32603));
    assert!(
        told(&mut rig, web).is_empty(),
        "nothing is told before it is kept"
    );
    let listed = call(
        &mut rig,
        web,
        "_ai.localix/work/list",
        json!({ "root": CWD }),
    )
    .unwrap();
    assert_eq!(listed["work"], json!([]), "taken back");
    assert_eq!(
        create(&mut rig, desk, "op-1", "Review").unwrap()["revision"],
        1,
        "and made when sent again"
    );
}
