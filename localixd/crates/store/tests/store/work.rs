//! The person's work (D5, steps 9 to 11): a change kept with its receipt in one transaction, there after
//! the file is opened again; a change SQLite refuses (a chat already another task's) keeps nothing
//! of it, its receipt included; a receipt forgotten with the change that drops it.

use localixd_contracts::ids::{DeviceId, HarnessId, ProjectId, SessionId, WorkId};
use localixd_contracts::store::{
    Chat, ProjectIdentity, Receipt, Store, WorkChange, WorkKept, WorkRecord, WorkWrite,
};
use localixd_store::SqliteStore;

pub(crate) fn task(id: &str, session: Option<&str>, revision: u64) -> WorkRecord {
    WorkRecord {
        id: WorkId::new(id.to_owned()),
        project: ProjectId::new("p-1".to_owned()),
        title: format!("Task {id}"),
        revision,
        made: 10,
        updated: 10 + revision,
        archived: None,
        chat: session.map(|s| Chat {
            session: SessionId::new(s.to_owned()),
            harness: HarnessId::try_from("codex-acp".to_owned()).unwrap(),
        }),
        resources: Vec::new(),
        column: localixd_contracts::ext::work::WorkColumn::Backlog,
        order: 1 << 20,
        note: String::new(),
        worker: None,
        blocked: String::new(),
        result: String::new(),
        steps: Vec::new(),
    }
}

pub(crate) fn receipt(operation: &str) -> Receipt {
    Receipt {
        device: DeviceId::try_from("desk".to_owned()).unwrap(),
        operation: operation.to_owned(),
        body: "{}".to_owned(),
        answer: "{\"work\":{}}".to_owned(),
        kept_until: 1_000,
    }
}

pub(crate) fn change(made: bool, work: WorkRecord, operation: &str) -> WorkWrite {
    WorkWrite {
        project: made.then(|| ProjectIdentity {
            id: ProjectId::new("p-1".to_owned()),
            root: "/w/app".to_owned(),
            made: 5,
            doing_limit: localixd_contracts::ext::work::DoingLimit::constant::<1>(),
        }),
        change: WorkChange::Keep {
            work,
            renumbered: Vec::new(),
        },
        receipt: receipt(operation),
        forget: Vec::new(),
    }
}

#[test]
fn a_change_and_its_receipt_are_kept_across_an_open() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("daemon.db");
    let mut store = SqliteStore::open(&path).unwrap();
    assert_eq!(Store::work(&store).unwrap(), WorkKept::default());
    Store::save_work(
        &mut store,
        &change(true, task("w-1", Some("s-1"), 1), "op-1"),
    )
    .unwrap();
    Store::save_work(
        &mut store,
        &change(false, task("w-1", Some("s-1"), 2), "op-2"),
    )
    .unwrap();
    store.close().unwrap();
    let again = SqliteStore::open(&path).unwrap();
    let kept = Store::work(&again).unwrap();
    assert_eq!(kept.projects.len(), 1);
    assert_eq!(
        kept.work,
        vec![task("w-1", Some("s-1"), 2)],
        "the change over what was kept"
    );
    assert_eq!(kept.receipts, vec![receipt("op-1"), receipt("op-2")]);
}

#[test]
fn a_change_sqlite_refuses_keeps_nothing_of_it_its_receipt_included() {
    let mut store = SqliteStore::open_in_memory().unwrap();
    Store::save_work(
        &mut store,
        &change(true, task("w-1", Some("s-1"), 1), "op-1"),
    )
    .unwrap();
    let taken = change(false, task("w-2", Some("s-1"), 1), "op-2");
    assert!(
        Store::save_work(&mut store, &taken).is_err(),
        "one chat is one task's"
    );
    let kept = Store::work(&store).unwrap();
    assert_eq!(kept.work, vec![task("w-1", Some("s-1"), 1)]);
    assert_eq!(
        kept.receipts,
        vec![receipt("op-1")],
        "no receipt of a change not kept"
    );
}

#[test]
fn a_receipt_goes_with_the_change_that_drops_it() {
    let mut store = SqliteStore::open_in_memory().unwrap();
    Store::save_work(&mut store, &change(true, task("w-1", None, 1), "op-1")).unwrap();
    let mut next = change(false, task("w-1", None, 2), "op-2");
    next.forget = vec![(
        DeviceId::try_from("desk".to_owned()).unwrap(),
        "op-1".to_owned(),
    )];
    Store::save_work(&mut store, &next).unwrap();
    assert_eq!(Store::work(&store).unwrap().receipts, vec![receipt("op-2")]);
}

#[test]
fn a_tasks_links_are_kept_in_order_replaced_whole_and_go_with_it() {
    use localixd_contracts::ext::work::{BranchName, WorkPath, WorkResource};
    use localixd_contracts::ids::TerminalId;
    let file = |path: &str| WorkResource::File {
        path: WorkPath::try_from(path.to_owned()).unwrap(),
    };
    let branch = WorkResource::GitBranch {
        repo_path: Some(WorkPath::try_from("vendored".to_owned()).unwrap()),
        branch: BranchName::try_from("main".to_owned()).unwrap(),
    };
    let terminal = WorkResource::Terminal {
        terminal_id: TerminalId::new("t-1".to_owned()),
    };
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("daemon.db");
    let mut store = SqliteStore::open(&path).unwrap();
    let mut linked = task("w-1", None, 1);
    linked.resources = vec![terminal.clone(), file("b.rs"), branch, file("a.rs")];
    Store::save_work(&mut store, &change(true, linked.clone(), "op-1")).unwrap();
    let kept = Store::work(&store).unwrap();
    assert_eq!(kept.work, vec![linked.clone()], "in the order added");

    linked.revision = 2;
    linked.resources = vec![file("a.rs"), terminal];
    Store::save_work(&mut store, &change(false, linked.clone(), "op-2")).unwrap();
    store.close().unwrap();
    let mut store = SqliteStore::open(&path).unwrap();
    assert_eq!(
        Store::work(&store).unwrap().work,
        vec![linked.clone()],
        "replaced whole"
    );

    let mut gone = change(false, linked.clone(), "op-3");
    gone.change = WorkChange::Delete(linked);
    Store::save_work(&mut store, &gone).unwrap();
    assert_eq!(
        Store::work(&store).unwrap().work,
        Vec::new(),
        "the task and its links are gone"
    );
    let mut again = task("w-1", None, 1);
    again.title = "Made again under the same id".to_owned();
    Store::save_work(&mut store, &change(false, again.clone(), "op-4")).unwrap();
    assert_eq!(
        Store::work(&store).unwrap().work,
        vec![again],
        "no link of the one deleted"
    );
}
