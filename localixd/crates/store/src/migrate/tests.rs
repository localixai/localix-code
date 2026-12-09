//! The runner with steps made for the test (M4, M7): a table rebuilt by SQLite's twelve steps
//! keeps its rows and the foreign-key setting; a rebuild that breaks a foreign key, and a step that
//! fails part way, are taken back whole; a step another daemon took meanwhile is not taken again.

use std::path::PathBuf;

use super::*;
use crate::steps::STEPS;

/// A copy of the v5 file every released daemon wrote, open, in a folder of its own.
fn v5() -> (tempfile::TempDir, PathBuf, Connection) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("daemon.db");
    let fixture = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/past/v5.db");
    std::fs::copy(fixture, &path).unwrap();
    let conn = Connection::open(&path).unwrap();
    (dir, path, conn)
}

/// Every row of the baseline's tables, in one order.
fn rows(conn: &Connection) -> Vec<String> {
    let mut statement = conn
        .prepare(
            "select id || harness || harness_session || cwd || ifnull(title, '-') || kept
               from sessions
             union all select harness || facts from harness_facts
             order by 1",
        )
        .unwrap();
    statement
        .query_map([], |row| row.get(0))
        .unwrap()
        .map(Result::unwrap)
        .collect()
}

fn at(conn: &Connection) -> i32 {
    version(conn).unwrap()
}

fn has_table(conn: &Connection, name: &str) -> bool {
    conn.query_row(
        "select exists (select 1 from sqlite_schema where type = 'table' and name = ?1)",
        [name],
        |row| row.get(0),
    )
    .unwrap()
}

/// `sessions` rebuilt with a column `alter table` cannot add (a check), by the twelve steps.
const REBUILD: Step = Step {
    version: 7,
    kind: Kind::Rebuild,
    sql: "
  create table new_sessions (
    id text primary key,
    harness text not null check (harness <> ''),
    harness_session text not null,
    cwd text not null,
    title text,
    kept integer not null,
    unique (harness, harness_session)
  );
  insert into new_sessions select id, harness, harness_session, cwd, title, kept from sessions;
  drop table sessions;
  alter table new_sessions rename to sessions;
",
};

#[test]
fn a_rebuild_keeps_the_rows_and_sets_foreign_keys_back() {
    let (_dir, path, mut conn) = v5();
    let before = rows(&conn);
    conn.pragma_update(None, "foreign_keys", true).unwrap();
    let steps = [STEPS[0], REBUILD];
    let migrated = run(&mut conn, &path, &steps).unwrap().unwrap();
    assert_eq!((migrated.from, migrated.to), (5, 7));
    assert_eq!(at(&conn), 7);
    assert_eq!(rows(&conn), before);
    let enforced: bool = conn
        .pragma_query_value(None, "foreign_keys", |row| row.get(0))
        .unwrap();
    assert!(enforced, "the setting is put back as it was");
}

#[test]
fn a_rebuild_that_breaks_a_foreign_key_is_taken_back() {
    let (_dir, path, mut conn) = v5();
    let broken = Step {
        version: 7,
        kind: Kind::Rebuild,
        sql: "
  create table titles (session text references sessions (id), title text);
  insert into titles values ('no such session', 'orphan');
",
    };
    let steps = [STEPS[0], broken];
    let error = run(&mut conn, &path, &steps).unwrap_err();
    assert!(matches!(error, Error::Check { to: 7, .. }), "{error}");
    assert_eq!(at(&conn), 6, "the step before stays");
    assert!(!has_table(&conn, "titles"));
}

#[test]
fn a_step_that_fails_part_way_leaves_the_version_before_it() {
    let (_dir, path, mut conn) = v5();
    let before = rows(&conn);
    let failing = Step {
        version: 6,
        kind: Kind::Plain,
        sql: "
  create table favorites (position integer primary key, value text not null unique);
  update sessions set title = 'changed';
  create table favorites (again);
",
    };
    let error = run(&mut conn, &path, &[failing]).unwrap_err();
    assert!(matches!(error, Error::Step { to: 6, .. }), "{error}");
    assert_eq!(at(&conn), 5);
    assert!(!has_table(&conn, "favorites"));
    assert_eq!(rows(&conn), before, "the rows are as they were");
}

#[test]
fn a_later_step_that_fails_keeps_the_steps_before_it() {
    let (_dir, path, mut conn) = v5();
    let failing = Step {
        version: 7,
        kind: Kind::Plain,
        sql: "create table no_such_column_in (x); select nothing from sessions;",
    };
    let error = run(&mut conn, &path, &[STEPS[0], failing]).unwrap_err();
    assert!(matches!(error, Error::Step { to: 7, .. }), "{error}");
    assert_eq!(at(&conn), 6);
    assert!(has_table(&conn, "favorites"));
    assert!(!has_table(&conn, "no_such_column_in"));
}

/// Two daemons read version 5; the second takes the step first. The first, under the write lock,
/// reads 6 and takes nothing: run again, the step's `create table` would fail.
#[test]
fn a_step_another_daemon_took_meanwhile_is_not_taken_again() {
    let (_dir, path, mut first) = v5();
    assert_eq!(at(&first), 5);
    let mut second = Connection::open(&path).unwrap();
    run(&mut second, &path, &STEPS[..1]).unwrap();
    in_transaction(&mut first, &path, &STEPS[0]).unwrap();
    assert_eq!(at(&first), 6);
}

#[test]
fn a_file_with_no_rows_is_migrated_without_a_copy() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("daemon.db");
    let mut conn = Connection::open(&path).unwrap();
    conn.execute_batch(crate::steps::BASELINE).unwrap();
    let migrated = run(&mut conn, &path, STEPS).unwrap().unwrap();
    assert_eq!(migrated.backup, None);
    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
}
