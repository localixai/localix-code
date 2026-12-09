//! The person's settings (`prefs`, D5): a key set, set again over its value, removed, every
//! kind of JSON value kept as it was given, there after the file is opened again, and a row
//! damaged by hand (a key that is no key, a value that is no JSON) read as nothing rather than
//! failing the read (S4). The limits are the core's; the store keeps what it is given.

use std::path::PathBuf;

use localixd_contracts::ext::prefs::{PrefKey, Prefs};
use localixd_contracts::store::Store;
use localixd_store::SqliteStore;
use rusqlite::Connection;
use serde_json::{Value, json};

fn key(text: &str) -> PrefKey {
    PrefKey::try_from(text.to_owned()).unwrap()
}

fn prefs(pairs: &[(&str, Value)]) -> Prefs {
    pairs
        .iter()
        .map(|(name, value)| (key(name), value.clone()))
        .collect()
}

fn path() -> (tempfile::TempDir, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("daemon.db");
    (dir, path)
}

#[test]
fn a_new_store_has_no_prefs() {
    let store = SqliteStore::open_in_memory().unwrap();
    assert_eq!(Store::prefs(&store).unwrap(), Prefs::new());
}

#[test]
fn a_key_is_set_set_again_and_removed() {
    let mut store = SqliteStore::open_in_memory().unwrap();
    let theme = key("desktop.theme");
    Store::set_pref(&mut store, &theme, Some(&json!("dark"))).unwrap();
    Store::set_pref(&mut store, &key("chat.enter-sends"), Some(&json!(true))).unwrap();
    Store::set_pref(&mut store, &theme, Some(&json!("light"))).unwrap();
    assert_eq!(
        Store::prefs(&store).unwrap(),
        prefs(&[
            ("chat.enter-sends", json!(true)),
            ("desktop.theme", json!("light"))
        ])
    );
    Store::set_pref(&mut store, &theme, None).unwrap();
    assert_eq!(
        Store::prefs(&store).unwrap(),
        prefs(&[("chat.enter-sends", json!(true))])
    );
    // Removing a key that is not there is no error and changes nothing.
    Store::set_pref(&mut store, &theme, None).unwrap();
    assert_eq!(Store::prefs(&store).unwrap().len(), 1);
}

#[test]
fn every_kind_of_value_is_kept_as_given() {
    let mut store = SqliteStore::open_in_memory().unwrap();
    let given = prefs(&[
        ("a.number", json!(1.25)),
        ("a.whole", json!(-7)),
        ("a.text", json!("Ünï \"quoted\"\n")),
        ("a.list", json!([1, "two", null, false])),
        (
            "a.object",
            json!({ "side": "right", "nested": { "x": [] } }),
        ),
        ("a.false", json!(false)),
    ]);
    for (name, value) in &given {
        Store::set_pref(&mut store, name, Some(value)).unwrap();
    }
    assert_eq!(Store::prefs(&store).unwrap(), given);
}

#[test]
fn the_prefs_survive_the_file_being_opened_again() {
    let (_dir, path) = path();
    let mut first = SqliteStore::open(&path).unwrap();
    let location = json!({ "side": "left", "width": 300 });
    Store::set_pref(&mut first, &key("vscode.location"), Some(&location)).unwrap();
    first.close().unwrap();
    let second = SqliteStore::open(&path).unwrap();
    assert_eq!(
        Store::prefs(&second).unwrap(),
        prefs(&[("vscode.location", location)])
    );
}

#[test]
fn a_row_that_is_no_key_or_no_json_reads_as_nothing() {
    let (_dir, path) = path();
    let mut store = SqliteStore::open(&path).unwrap();
    Store::set_pref(&mut store, &key("kept"), Some(&json!(1))).unwrap();
    let conn = Connection::open(&path).unwrap();
    let too_long = "a".repeat(65);
    for (name, value) in [
        ("Not A Key", "1"),
        ("broken", "{not json"),
        (too_long.as_str(), "2"),
    ] {
        conn.execute(
            "insert into prefs (key, value) values (?1, ?2)",
            [name, value],
        )
        .unwrap();
    }
    assert_eq!(Store::prefs(&store).unwrap(), prefs(&[("kept", json!(1))]));
}
