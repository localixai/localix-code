//! The current format's schema, recorded (`tests/fixtures/schema-current.sql`, AGENTS.md M3): a
//! new file and the recorded current file have it exactly; `migrations.rs` holds every migrated
//! file to it too. The dump is `sqlite_schema` without its page numbers, a table before its
//! indexes, in the order of their names, each statement as SQLite keeps it with trailing spaces
//! cut, and the version first.

use std::fmt::Write as _;
use std::fs;
use std::path::Path;

use localixd_store::SqliteStore;
use rusqlite::Connection;

use super::recorded_format::fixtures;

/// The schema of the file at `path`, in the golden file's form.
pub(super) fn dump(path: &Path) -> String {
    let conn = Connection::open(path).unwrap();
    let version: i32 = conn
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .unwrap();
    let mut out = format!("-- user_version {version}\n");
    let mut entries = conn
        .prepare(
            "select type, name, tbl_name, sql from sqlite_schema
             order by tbl_name, type desc, name",
        )
        .unwrap();
    let rows = entries
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, Option<String>>(3)?,
            ))
        })
        .unwrap();
    for row in rows {
        let (kind, name, table, sql) = row.unwrap();
        match sql {
            Some(sql) => {
                writeln!(out, "\n-- {kind} {name} on {table}").unwrap();
                for line in sql.lines() {
                    out.push_str(line.trim_end());
                    out.push('\n');
                }
            }
            None => writeln!(out, "\n-- {kind} {name} on {table}, made by SQLite").unwrap(),
        }
    }
    out
}

/// The golden schema, as recorded.
pub(super) fn golden() -> String {
    fs::read_to_string(fixtures().join("schema-current.sql")).unwrap()
}

#[test]
fn a_new_file_has_the_current_schema() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("daemon.db");
    let store = SqliteStore::open(&path).unwrap();
    assert_eq!(store.migrated(), None, "a new file is made, not migrated");
    store.close().unwrap();
    assert_eq!(dump(&path), golden());
}

#[test]
fn the_recorded_current_file_has_the_current_schema() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("daemon.db");
    fs::copy(fixtures().join("recorded-format.db"), &path).unwrap();
    assert_eq!(dump(&path), golden());
}
