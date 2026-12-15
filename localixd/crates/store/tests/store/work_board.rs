//! The board of the work (step 11): a task's column, place, note, worker, block, result and steps
//! kept and read back whole; the tasks renumbered with it change only their place, revision and
//! moment; a project's limit kept over its identity; a task's steps read back at most
//! `STEPS_KEPT`, the oldest gone; a deleted task's steps go with it.

use localixd_contracts::ext::work::{DoingLimit, STEPS_KEPT, WorkActor, WorkColumn, WorkerName};
use localixd_contracts::ids::{DeviceId, ProjectId};
use localixd_contracts::store::{ProjectIdentity, Store, TaskStep, WorkChange, WorkWrite};
use localixd_store::SqliteStore;

use crate::work::{change, receipt, task};

fn step(at: u64, to: Option<WorkColumn>, text: Option<&str>) -> TaskStep {
    TaskStep {
        at,
        by: WorkActor::Worker {
            name: WorkerName::try_from("tests".to_owned()).unwrap(),
        },
        device: DeviceId::try_from("desk".to_owned()).unwrap(),
        to,
        text: text.map(str::to_owned),
    }
}

#[test]
fn a_tasks_board_fields_and_steps_are_kept_across_an_open() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("daemon.db");
    let mut store = SqliteStore::open(&path).unwrap();
    let mut held = task("w-1", None, 3);
    held.column = WorkColumn::Doing;
    held.order = 42;
    held.note = "line one\nline two".to_owned();
    held.worker = Some(WorkerName::try_from("tests".to_owned()).unwrap());
    held.blocked = "waits for the key".to_owned();
    held.result = "half done".to_owned();
    held.steps = vec![
        step(1, Some(WorkColumn::Backlog), None),
        TaskStep {
            by: WorkActor::Person,
            ..step(2, None, Some("go on"))
        },
        TaskStep {
            by: WorkActor::Agent,
            ..step(3, Some(WorkColumn::Doing), None)
        },
    ];
    Store::save_work(&mut store, &change(true, held.clone(), "op-1")).unwrap();
    store.close().unwrap();
    let store = SqliteStore::open(&path).unwrap();
    assert_eq!(Store::work(&store).unwrap().work, vec![held]);
}

#[test]
fn the_tasks_renumbered_change_only_their_place_revision_and_moment() {
    let mut store = SqliteStore::open_in_memory().unwrap();
    let mut other = task("w-2", None, 1);
    other.note = "kept".to_owned();
    Store::save_work(&mut store, &change(true, other.clone(), "op-1")).unwrap();
    let mut moved = other.clone();
    moved.order = 7;
    moved.revision = 2;
    moved.updated = 99;
    moved.note = "a note the renumbering never writes".to_owned();
    let write = WorkWrite {
        change: WorkChange::Keep {
            work: task("w-1", None, 1),
            renumbered: vec![moved],
        },
        ..change(false, task("w-1", None, 1), "op-2")
    };
    Store::save_work(&mut store, &write).unwrap();
    let kept = Store::work(&store).unwrap().work;
    let expected = localixd_contracts::store::WorkRecord {
        order: 7,
        revision: 2,
        updated: 99,
        ..other
    };
    assert_eq!(kept, vec![task("w-1", None, 1), expected]);
}

#[test]
fn a_projects_limit_is_kept_over_its_identity() {
    let mut store = SqliteStore::open_in_memory().unwrap();
    Store::save_work(&mut store, &change(true, task("w-1", None, 1), "op-1")).unwrap();
    let project = ProjectIdentity {
        id: ProjectId::new("p-1".to_owned()),
        root: "/w/app".to_owned(),
        made: 5,
        doing_limit: DoingLimit::constant::<4>(),
    };
    let write = WorkWrite {
        project: None,
        change: WorkChange::Project(project.clone()),
        receipt: receipt("op-2"),
        forget: Vec::new(),
    };
    Store::save_work(&mut store, &write).unwrap();
    let kept = Store::work(&store).unwrap();
    assert_eq!(kept.projects, vec![project]);
    assert_eq!(kept.work, vec![task("w-1", None, 1)], "no task changes");
}

#[test]
fn at_most_the_last_steps_are_kept_and_they_go_with_their_task() {
    let mut store = SqliteStore::open_in_memory().unwrap();
    let mut long = task("w-1", None, 1);
    let steps = u64::try_from(STEPS_KEPT).unwrap() + 5;
    long.steps = (0..steps).map(|at| step(at, None, Some("said"))).collect();
    Store::save_work(&mut store, &change(true, long.clone(), "op-1")).unwrap();
    let kept = Store::work(&store).unwrap().work;
    assert_eq!(kept[0].steps.len(), STEPS_KEPT);
    assert_eq!(kept[0].steps[0].at, 5, "the oldest went");
    let mut gone = change(false, long.clone(), "op-2");
    gone.change = WorkChange::Delete(long);
    Store::save_work(&mut store, &gone).unwrap();
    let mut again = task("w-1", None, 1);
    again.title = "Made again".to_owned();
    Store::save_work(&mut store, &change(false, again.clone(), "op-3")).unwrap();
    assert_eq!(
        Store::work(&store).unwrap().work,
        vec![again],
        "no step left"
    );
}
