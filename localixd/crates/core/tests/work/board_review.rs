//! The board's rules at their edges: a move that renumbers its column is a change even when the
//! task keeps its own number; only a task leaving `doing` is unblocked; the limit is one rule on
//! every path a task comes to count for its holder (a move, a worker named, a block cleared, a
//! restore), counted for the holder after the change; and each move, comment, result and reason
//! is a step of its own, in that order.

use localixd_contracts::ext::work::{DoingLimit, WorkColumn, WorkerName};
use localixd_contracts::ids::{ProjectId, WorkId};
use localixd_contracts::store::{ProjectIdentity, WorkKept, WorkRecord};
use serde_json::{Value, json};

use crate::board::{reason, update};
use crate::kit::{call, device, listed};
use crate::rig::{CWD, Rig};

const GAP: u64 = 1 << 20;

fn task(id: &str, column: WorkColumn, order: u64, worker: Option<&str>) -> WorkRecord {
    WorkRecord {
        id: WorkId::new(id.to_owned()),
        project: ProjectId::new("p-1".to_owned()),
        title: id.to_owned(),
        revision: 1,
        made: 1_700_000_000_000,
        updated: 1_700_000_000_000,
        archived: None,
        chat: None,
        resources: Vec::new(),
        column,
        order,
        note: String::new(),
        worker: worker.map(|name| WorkerName::try_from(name.to_owned()).unwrap()),
        blocked: String::new(),
        result: String::new(),
        steps: Vec::new(),
    }
}

/// A rig whose store kept `tasks` in one project of the rig's folder.
fn kept(tasks: Vec<WorkRecord>) -> Rig {
    let project = ProjectIdentity {
        id: ProjectId::new("p-1".to_owned()),
        root: CWD.to_owned(),
        made: 1_700_000_000_000,
        doing_limit: DoingLimit::constant::<1>(),
    };
    Rig::new().working(WorkKept {
        projects: vec![project],
        work: tasks,
        receipts: Vec::new(),
    })
}

fn get(rig: &mut Rig, conn: localixd_core::ConnId, id: &str) -> Value {
    call(rig, conn, "_ai.localix/work/get", json!({ "workId": id })).unwrap()["work"].clone()
}

#[test]
fn a_move_that_renumbers_its_column_is_kept_even_when_the_task_keeps_its_number() {
    let mut rig = kept(vec![
        task("a", WorkColumn::Todo, GAP, None),
        task("b", WorkColumn::Todo, GAP + 1, None),
        task("t", WorkColumn::Todo, 2 * GAP, None),
    ]);
    let desk = rig.client_with(device("desk", None));
    let t = get(&mut rig, desk, "t");
    let moved = update(&mut rig, desk, "op-1", &t, json!({ "before": "b" })).unwrap();
    assert_eq!(moved["revision"], 2, "a change");
    let mut todo = listed(&mut rig, desk);
    todo.sort_by_key(|task| task["order"].as_u64().unwrap());
    let order: Vec<&str> = todo
        .iter()
        .map(|task| task["workId"].as_str().unwrap())
        .collect();
    assert_eq!(order, ["a", "t", "b"]);
}

#[test]
fn only_a_task_leaving_doing_is_unblocked() {
    let mut rig = kept(vec![task("t", WorkColumn::Todo, GAP, None)]);
    let desk = rig.client_with(device("desk", None));
    let t = get(&mut rig, desk, "t");
    let blocked = update(&mut rig, desk, "op-1", &t, json!({ "blocked": "waits" })).unwrap();
    let moved = update(
        &mut rig,
        desk,
        "op-2",
        &blocked,
        json!({ "column": "review" }),
    )
    .unwrap();
    assert_eq!(moved["blocked"], "waits", "it never was in doing");
}

#[test]
fn the_agent_taking_a_workers_task_into_doing_counts_as_the_agent() {
    let mut rig = kept(vec![
        task("mine", WorkColumn::Doing, GAP, None),
        task("theirs", WorkColumn::Todo, GAP, Some("tests")),
    ]);
    let desk = rig.client_with(device("desk", None));
    let theirs = get(&mut rig, desk, "theirs");
    let agent = json!({ "kind": "agent" });
    let fields = json!({ "column": "doing", "actor": agent });
    let refused = update(&mut rig, desk, "op-1", &theirs, fields).unwrap_err();
    assert!(reason(refused).contains("the agent"), "the agent takes it");
}

#[test]
fn the_limit_holds_on_every_path_a_task_comes_to_count() {
    let tests = || json!({ "kind": "worker", "name": "tests" });
    let mut rig = kept(vec![
        task("held", WorkColumn::Doing, GAP, Some("tests")),
        task("free", WorkColumn::Doing, 2 * GAP, None),
        task("stuck", WorkColumn::Doing, 3 * GAP, Some("tests")),
        task("away", WorkColumn::Doing, 4 * GAP, Some("tests")),
    ]);
    let desk = rig.client_with(device("desk", None));
    // A blocked one and an archived one, set by the person.
    let stuck = get(&mut rig, desk, "stuck");
    let stuck = update(&mut rig, desk, "p-1", &stuck, json!({ "blocked": "waits" })).unwrap();
    let away = get(&mut rig, desk, "away");
    let away = update(&mut rig, desk, "p-2", &away, json!({ "archived": true })).unwrap();
    let free = get(&mut rig, desk, "free");
    let named = json!({ "worker": "tests", "actor": tests() });
    assert!(reason(update(&mut rig, desk, "w-1", &free, named).unwrap_err()).contains("limit"));
    let unblocked = json!({ "blocked": "", "actor": tests() });
    let refused = update(&mut rig, desk, "w-2", &stuck, unblocked).unwrap_err();
    assert!(reason(refused).contains("limit"), "a block cleared");
    let restored = json!({ "archived": false, "actor": tests() });
    let refused = update(&mut rig, desk, "w-3", &away, restored).unwrap_err();
    assert!(reason(refused).contains("limit"), "a restore");
    let handed = json!({ "worker": "tests", "actor": { "kind": "agent" } });
    let refused = update(&mut rig, desk, "w-4", &free, handed).unwrap_err();
    assert!(
        reason(refused).contains("tests"),
        "the agent handing it to a worker at the limit"
    );
    let person = update(&mut rig, desk, "p-3", &free, json!({ "worker": "tests" }));
    assert_eq!(
        person.unwrap()["worker"],
        "tests",
        "a person may go past it"
    );
}

#[test]
fn each_move_comment_result_and_reason_is_a_step_of_its_own_in_that_order() {
    let mut rig = kept(vec![task("t", WorkColumn::Doing, GAP, None)]);
    let desk = rig.client_with(device("desk", None));
    let t = get(&mut rig, desk, "t");
    let fields = json!({ "column": "review", "comment": "see the diff", "result": "done",
        "blocked": "" });
    let after = update(&mut rig, desk, "op-1", &t, fields).unwrap();
    let steps: Vec<(Value, Value)> = (after["steps"].as_array().unwrap().iter())
        .map(|step| {
            (
                step.get("to").cloned().unwrap_or(Value::Null),
                step.get("text").cloned().unwrap_or(Value::Null),
            )
        })
        .collect();
    let expected = vec![
        (json!("review"), Value::Null),
        (Value::Null, json!("see the diff")),
        (Value::Null, json!("done")),
    ];
    assert_eq!(steps, expected, "an empty reason clears and says nothing");
    let why = json!({ "blocked": "waits", "result": "half", "comment": "stuck" });
    let after = update(&mut rig, desk, "op-2", &after, why).unwrap();
    let texts: Vec<&str> = (after["steps"].as_array().unwrap()[3..].iter())
        .map(|step| step["text"].as_str().unwrap())
        .collect();
    assert_eq!(texts, ["stuck", "half", "waits"]);
}
