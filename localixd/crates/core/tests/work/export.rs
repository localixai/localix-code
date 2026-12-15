//! A project's export (`work/export`, S1): every task, archived ones too, in the order made, a
//! page of 100 at a time, all pages of one state of the work (a change after the first page
//! answers the next with `reset`); one task alone by `workId`; refused to a device that may not
//! read the project, a task elsewhere being one that does not exist.

use serde_json::{Value, json};

use crate::kit::{call, create, device};
use crate::rig::{CWD, Rig};

fn export(
    rig: &mut Rig,
    conn: localixd_core::ConnId,
    params: Value,
) -> Result<Value, (i32, Value)> {
    call(rig, conn, "_ai.localix/work/export", params)
}

#[test]
fn a_project_is_exported_whole_in_pages_of_one_state() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    let mut made = Vec::new();
    for n in 0..101 {
        rig.now += 1;
        made.push(create(&mut rig, desk, &format!("c{n}"), &format!("Task {n}")).unwrap());
    }
    let archive =
        json!({ "operationId": "x", "workId": made[3]["workId"], "revision": 1, "archived": true });
    call(&mut rig, desk, "_ai.localix/work/update", archive).unwrap();
    let first = export(&mut rig, desk, json!({ "root": CWD })).unwrap();
    assert_eq!(first["format"], 1);
    assert_eq!(first["root"], CWD);
    let work = first["work"].as_array().unwrap();
    assert_eq!(work.len(), 100);
    assert_eq!(work[0]["title"], "Task 0", "in the order made");
    assert!(work[3].get("archivedAt").is_some(), "archived ones too");
    let next = json!({ "projectId": first["projectId"], "page": first["nextPage"] });
    let second = export(&mut rig, desk, next.clone()).unwrap();
    assert_eq!(second["work"].as_array().unwrap().len(), 1);
    assert_eq!(second["work"][0]["title"], "Task 100");
    assert!(second.get("nextPage").is_none());

    let rename = json!({ "operationId": "r", "workId": made[0]["workId"], "revision": 1, "title": "Changed" });
    call(&mut rig, desk, "_ai.localix/work/update", rename).unwrap();
    let stale = export(&mut rig, desk, next).unwrap();
    assert_eq!(
        stale["reset"], true,
        "a change after the first page: export again"
    );
    assert_eq!(stale["work"], json!([]));
    let bad = json!({ "projectId": first["projectId"], "page": "not a page" });
    assert_eq!(export(&mut rig, desk, bad).unwrap_err().0, -32602);
}

#[test]
fn one_task_is_exported_alone_and_only_to_a_device_that_may_read_it() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    let away = rig.client_with(device("away", Some(&["/elsewhere"])));
    let task = create(&mut rig, desk, "a", "Review").unwrap();
    let one = export(&mut rig, desk, json!({ "workId": task["workId"] })).unwrap();
    assert_eq!(one["work"], json!([task]));
    assert_eq!(one["projectId"], task["projectId"]);
    let (code, data) = export(&mut rig, away, json!({ "workId": task["workId"] })).unwrap_err();
    assert_eq!(code, -32602, "a task elsewhere is one that does not exist");
    assert!(!data.to_string().contains("Review"), "{data}");
    let (code, _) = export(&mut rig, away, json!({ "projectId": task["projectId"] })).unwrap_err();
    assert_eq!(code, -32003);
    let both = json!({ "projectId": task["projectId"], "workId": task["workId"] });
    assert_eq!(export(&mut rig, desk, both).unwrap_err().0, -32602);
}
