//! The starred models (`favorites`, D5): kept in the order they were starred, replaced whole in
//! one transaction, there after the file is opened again, and a row damaged by hand reads as
//! nothing rather than failing the read (S4).

use std::path::PathBuf;

use localixd_contracts::ext::models::ModelValue;
use localixd_contracts::store::Store;
use localixd_store::SqliteStore;
use rusqlite::Connection;

fn values(names: &[&str]) -> Vec<ModelValue> {
    names
        .iter()
        .map(|name| ModelValue::try_from((*name).to_owned()).unwrap())
        .collect()
}

fn path() -> (tempfile::TempDir, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("daemon.db");
    (dir, path)
}

#[test]
fn a_new_store_has_no_favorites() {
    let store = SqliteStore::open_in_memory().unwrap();
    assert_eq!(Store::favorites(&store).unwrap(), values(&[]));
}

#[test]
fn the_list_is_kept_in_the_order_it_was_given() {
    let mut store = SqliteStore::open_in_memory().unwrap();
    Store::set_favorites(&mut store, &values(&["sonnet", "gpt-5", "haiku"])).unwrap();
    assert_eq!(
        Store::favorites(&store).unwrap(),
        values(&["sonnet", "gpt-5", "haiku"])
    );
}

#[test]
fn a_new_list_replaces_the_old_whole_and_a_repeat_keeps_its_first_place() {
    let mut store = SqliteStore::open_in_memory().unwrap();
    Store::set_favorites(&mut store, &values(&["a", "b", "c"])).unwrap();
    Store::set_favorites(&mut store, &values(&["c", "a", "c", "d"])).unwrap();
    assert_eq!(Store::favorites(&store).unwrap(), values(&["c", "a", "d"]));
    Store::set_favorites(&mut store, &[]).unwrap();
    assert_eq!(Store::favorites(&store).unwrap(), values(&[]));
}

#[test]
fn the_list_survives_the_file_being_opened_again() {
    let (_dir, path) = path();
    let mut first = SqliteStore::open(&path).unwrap();
    Store::set_favorites(&mut first, &values(&["x/model:beta", "another"])).unwrap();
    first.close().unwrap();
    let second = SqliteStore::open(&path).unwrap();
    assert_eq!(
        Store::favorites(&second).unwrap(),
        values(&["x/model:beta", "another"])
    );
}

#[test]
fn a_row_that_is_no_model_value_reads_as_nothing() {
    let (_dir, path) = path();
    let mut store = SqliteStore::open(&path).unwrap();
    Store::set_favorites(&mut store, &values(&["kept"])).unwrap();
    let conn = Connection::open(&path).unwrap();
    conn.execute("insert into favorites (position, value) values (9, '')", [])
        .unwrap();
    conn.execute(
        "insert into favorites (position, value) values (10, ?1)",
        [&"x".repeat(300)],
    )
    .unwrap();
    assert_eq!(Store::favorites(&store).unwrap(), values(&["kept"]));
}
