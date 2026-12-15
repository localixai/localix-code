//! The projects the person opened (D5): the list replaced whole, pins and moments kept as given,
//! there after the file is opened again, and a row damaged by hand read as nothing rather than
//! failing the read (S4). The order, the bounds and the pins' rules are the core's; the store
//! keeps what it is given.

use localixd_contracts::store::{ProjectRecord, Store};
use localixd_store::SqliteStore;
use rusqlite::Connection;

fn project(path: &str, pinned: Option<u32>, opened: u64, repo: bool) -> ProjectRecord {
    ProjectRecord {
        path: path.to_owned(),
        pinned,
        opened,
        repo,
    }
}

fn sorted(mut projects: Vec<ProjectRecord>) -> Vec<ProjectRecord> {
    projects.sort();
    projects
}

#[test]
fn a_new_store_has_no_projects() {
    let store = SqliteStore::open_in_memory().unwrap();
    assert_eq!(Store::projects(&store).unwrap(), Vec::new());
}

#[test]
fn the_list_is_replaced_whole() {
    let mut store = SqliteStore::open_in_memory().unwrap();
    let first = vec![
        project("/w/a", Some(1), 10, true),
        project("/w/b", None, 20, false),
    ];
    Store::set_projects(&mut store, &first).unwrap();
    assert_eq!(sorted(Store::projects(&store).unwrap()), first);
    let second = vec![
        project("/w/b", Some(3), 30, true),
        project("/w/c", None, u64::from(u32::MAX) * 1000, false),
    ];
    Store::set_projects(&mut store, &second).unwrap();
    assert_eq!(sorted(Store::projects(&store).unwrap()), second);
    Store::set_projects(&mut store, &[]).unwrap();
    assert_eq!(Store::projects(&store).unwrap(), Vec::new());
}

#[test]
fn the_projects_are_there_after_the_file_is_opened_again() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("daemon.db");
    let kept = vec![project("/w/a", None, 1_765_000_000_000, true)];
    {
        let mut store = SqliteStore::open(&path).unwrap();
        Store::set_projects(&mut store, &kept).unwrap();
        store.close().unwrap();
    }
    let store = SqliteStore::open(&path).unwrap();
    assert_eq!(Store::projects(&store).unwrap(), kept);
}

#[test]
fn rows_damaged_by_hand_read_as_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("daemon.db");
    SqliteStore::open(&path).unwrap().close().unwrap();
    let conn = Connection::open(&path).unwrap();
    conn.execute_batch(
        "insert into projects values ('/w/good', null, 5, 1);
         insert into projects values ('', null, 5, 0);
         insert into projects values ('/w/pin', -1, 5, 0);
         insert into projects values ('/w/when', null, -5, 0);
         insert into projects values ('/w/repo', null, 5, 2);",
    )
    .unwrap();
    drop(conn);
    let store = SqliteStore::open(&path).unwrap();
    assert_eq!(
        Store::projects(&store).unwrap(),
        vec![project("/w/good", None, 5, true)]
    );
}
