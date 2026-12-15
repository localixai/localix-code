//! The board on the work: a task's column and place given by the daemon (the end of a column, the
//! middle of a gap, a column numbered again when there is no room, each task it moved told), its
//! note and steps (at most `STEPS_KEPT`), kept with the work's revisions and receipts. Who may do
//! what, and the limit, are `board_rules.rs`.

use localixd_contracts::ext::work::STEPS_KEPT;
use localixd_core::ConnId;
use serde_json::{Value, json};

use crate::kit::{call, create, device, told};
use crate::rig::{CWD, Rig};

/// 2^20: the distance the daemon gives between places.
const GAP: u64 = 1 << 20;

/// `update` of `work` at its revision with `fields`, answered.
pub(crate) fn update(
    rig: &mut Rig,
    conn: ConnId,
    operation: &str,
    work: &Value,
    fields: impl Into<Value>,
) -> Result<Value, (i32, Value)> {
    let fields: Value = fields.into();
    let mut params = json!({ "operationId": operation, "workId": work["workId"],
        "revision": work["revision"] });
    for (key, value) in fields.as_object().unwrap() {
        params[key] = value.clone();
    }
    call(rig, conn, "_ai.localix/work/update", params).map(|done| done["work"].clone())
}

/// A task made in `column`.
pub(crate) fn made_in(rig: &mut Rig, conn: ConnId, operation: &str, column: &str) -> Value {
    let params = json!({ "operationId": operation, "root": CWD, "title": operation,
        "column": column });
    call(rig, conn, "_ai.localix/work/create", params).unwrap()["work"].clone()
}

pub(crate) fn reason((code, data): (i32, Value)) -> String {
    assert_eq!(code, -32602, "{data}");
    data["reason"].as_str().unwrap_or_default().to_owned()
}

#[test]
fn a_new_task_goes_to_the_end_of_backlog_with_its_step_and_the_list_says_the_limit() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    let first = create(&mut rig, desk, "op-1", "One").unwrap();
    let second = create(&mut rig, desk, "op-2", "Two").unwrap();
    assert_eq!(
        (first["column"].clone(), first["order"].clone()),
        (json!("backlog"), json!(GAP))
    );
    assert_eq!(second["order"], json!(2 * GAP), "at the end");
    let step = json!([{ "at": first["createdAt"], "by": { "kind": "person" }, "device": "desk",
        "to": "backlog" }]);
    assert_eq!(first["steps"], step);
    for absent in ["note", "worker", "blocked", "result"] {
        assert!(first.get(absent).is_none(), "{absent}");
    }
    let page = call(
        &mut rig,
        desk,
        "_ai.localix/work/list",
        json!({ "root": CWD }),
    )
    .unwrap();
    assert_eq!(page["doingLimit"], 1);
}

#[test]
fn a_move_takes_the_middle_of_the_gap_and_changes_no_other_task() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    let web = rig.client_with(device("web", None));
    let a = made_in(&mut rig, desk, "a", "todo");
    let b = made_in(&mut rig, desk, "b", "todo");
    let c = made_in(&mut rig, desk, "c", "backlog");
    told(&mut rig, web);
    let fields = json!({ "column": "todo", "before": b["workId"] });
    let moved = update(&mut rig, desk, "op-1", &c, fields).unwrap();
    assert_eq!(moved["column"], "todo");
    assert_eq!(moved["order"], json!(GAP + GAP / 2), "between a and b");
    assert_eq!(
        told(&mut rig, web),
        vec![moved.clone()],
        "no other task changed"
    );
    let last = moved["steps"].as_array().unwrap().last().cloned().unwrap();
    assert_eq!(
        (last["to"].clone(), last.get("text")),
        (json!("todo"), None)
    );
    // Already there: nothing changes, nothing is told.
    let again = update(
        &mut rig,
        desk,
        "op-2",
        &moved,
        json!({ "before": b["workId"] }),
    );
    assert_eq!(again.unwrap(), moved);
    assert_eq!(told(&mut rig, web), Vec::<Value>::new());
    let before_itself = update(
        &mut rig,
        desk,
        "op-3",
        &moved,
        json!({ "before": c["workId"] }),
    );
    assert!(reason(before_itself.unwrap_err()).contains("itself"));
    let elsewhere = update(
        &mut rig,
        desk,
        "op-4",
        &a,
        json!({ "column": "done", "before": b["workId"] }),
    );
    assert!(reason(elsewhere.unwrap_err()).contains("column"));
}

#[test]
fn with_no_room_the_column_is_numbered_again_and_each_task_it_moved_is_told() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    let web = rig.client_with(device("web", None));
    let _a = made_in(&mut rig, desk, "a", "todo");
    let b = made_in(&mut rig, desk, "b", "todo");
    let mut renumbered = false;
    for n in 0..24 {
        let task = made_in(&mut rig, desk, &format!("x{n}"), "backlog");
        told(&mut rig, web);
        let fields = json!({ "column": "todo", "before": b["workId"] });
        let moved = update(&mut rig, desk, &format!("m{n}"), &task, fields).unwrap();
        let heard = told(&mut rig, web);
        if heard.len() > 1 {
            renumbered = true;
            assert_eq!(heard[0], moved, "the task first");
            for other in &heard[1..] {
                assert_eq!(other["order"].as_u64().unwrap() % GAP, 0, "one gap apart");
            }
        }
    }
    assert!(renumbered, "24 tasks in one gap of 2^20 leave no room");
    let mut todo: Vec<Value> = crate::kit::listed(&mut rig, desk)
        .into_iter()
        .filter(|task| task["column"] == "todo")
        .collect();
    todo.sort_by_key(|task| task["order"].as_u64().unwrap());
    let titles: Vec<&str> = todo
        .iter()
        .map(|task| task["title"].as_str().unwrap())
        .collect();
    let mut expected = vec!["a".to_owned()];
    expected.extend((0..24).map(|n| format!("x{n}")));
    expected.push("b".to_owned());
    assert_eq!(titles, expected, "each before b, after the ones before it");
}

#[test]
fn a_comment_alone_is_a_change_and_the_steps_keep_the_last_ones() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    let mut task = create(&mut rig, desk, "op-0", "Long").unwrap();
    let note = json!({ "note": "line one\nline two" });
    task = update(&mut rig, desk, "note", &task, note).unwrap();
    assert_eq!(task["note"], "line one\nline two");
    assert_eq!(
        task["steps"].as_array().unwrap().len(),
        1,
        "a note is no step"
    );
    for n in 0..STEPS_KEPT + 5 {
        let comment = json!({ "comment": format!("said {n}") });
        let next = update(&mut rig, desk, &format!("c{n}"), &task, comment).unwrap();
        assert_eq!(next["revision"], task["revision"].as_u64().unwrap() + 1);
        task = next;
    }
    let steps = task["steps"].as_array().unwrap();
    assert_eq!(steps.len(), STEPS_KEPT);
    assert_eq!(
        steps.last().unwrap()["text"],
        format!("said {}", STEPS_KEPT + 4)
    );
    let cleared = update(&mut rig, desk, "clear", &task, json!({ "note": "" })).unwrap();
    assert!(cleared.get("note").is_none());
}

#[test]
fn a_stale_move_is_refused_with_the_task_now_and_its_retry_answers_as_before() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    let task = made_in(&mut rig, desk, "a", "todo");
    let moved = update(&mut rig, desk, "op-1", &task, json!({ "column": "doing" })).unwrap();
    let stale = update(&mut rig, desk, "op-2", &task, json!({ "column": "review" }));
    let (code, data) = stale.unwrap_err();
    assert_eq!((code, data["work"].clone()), (-32013, moved.clone()));
    let again = update(&mut rig, desk, "op-1", &task, json!({ "column": "doing" }));
    assert_eq!(
        again.unwrap(),
        moved,
        "the receipt answers as the first time"
    );
}
