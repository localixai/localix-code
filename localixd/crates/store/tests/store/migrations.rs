//! Migrations of the store (AGENTS.md M3-M6, M9), on the files released daemons wrote: every
//! version that was ever current has a recording in `tests/fixtures/past/` (`v<N>.db`, its
//! `.sql` and the `.json` it reads back as); each opens here migrated to the current schema with
//! its rows, a copy of it kept beside it, and a second open does nothing. A file of a newer or
//! never released version is refused untouched byte for byte; a step that fails leaves the file
//! at its version with its rows; a copy that cannot be made stops the migration before it
//! starts; two daemons opening one old file at once migrate it once.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Barrier;

use localixd_contracts::store::StoreError;
use localixd_store::{Error, OLDEST_VERSION, STORE_VERSION, SqliteStore};
use rusqlite::Connection;
use tempfile::TempDir;

use super::golden::{dump, golden};
use super::recorded_format::{
    facts_read_as_recorded, favorites_read_as_recorded, fixtures, prefs_read_as_recorded,
    projects_read_as_recorded, queues_read_as_recorded, recorded, sessions_read_as_recorded,
    work_read_as_recorded,
};

/// The versions recorded in `past/`, in order.
fn past() -> Vec<u32> {
    let mut versions: Vec<u32> = fs::read_dir(fixtures().join("past"))
        .unwrap()
        .filter_map(|entry| {
            let name = entry.unwrap().file_name().into_string().unwrap();
            name.strip_prefix('v')?.strip_suffix(".db")?.parse().ok()
        })
        .collect();
    versions.sort_unstable();
    versions
}

/// A copy of the recording of `version`, in a folder of its own.
fn copy_of(version: u32) -> (TempDir, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("daemon.db");
    fs::copy(fixtures().join(format!("past/v{version}.db")), &path).unwrap();
    (dir, path)
}

fn version(path: &Path) -> i32 {
    Connection::open(path)
        .unwrap()
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .unwrap()
}

/// The copies beside the file, by name.
fn backups(dir: &Path) -> Vec<PathBuf> {
    let mut found: Vec<PathBuf> = fs::read_dir(dir)
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .filter(|path| {
            path.file_name()
                .and_then(|name| name.to_str())
                .is_some_and(|name| name.starts_with("daemon.db.bak-v"))
        })
        .collect();
    found.sort();
    found
}

fn session_count(path: &Path) -> i64 {
    Connection::open(path)
        .unwrap()
        .query_row("select count(*) from sessions", [], |row| row.get(0))
        .unwrap()
}

#[test]
fn every_version_once_current_has_a_recording() {
    let expected: Vec<u32> = (OLDEST_VERSION..STORE_VERSION).collect();
    assert_eq!(
        past(),
        expected,
        "a new step moves the current recording into past/ as v<its version> (fixtures README)"
    );
}

#[test]
fn every_past_version_migrates_to_the_current_schema_with_its_rows() {
    for from in past() {
        let (dir, path) = copy_of(from);
        let mut store = SqliteStore::open(&path).unwrap();
        let migrated = store.migrated().unwrap().clone();
        assert_eq!((migrated.from, migrated.to), (from, STORE_VERSION));
        let expected = recorded(&format!("past/v{from}.json"));
        sessions_read_as_recorded(&mut store, &expected);
        facts_read_as_recorded(&store, &expected);
        favorites_read_as_recorded(&store, &expected);
        prefs_read_as_recorded(&store, &expected);
        projects_read_as_recorded(&store, &expected);
        work_read_as_recorded(&store, &expected);
        queues_read_as_recorded(&store, &expected);
        store.close().unwrap();
        assert_eq!(dump(&path), golden(), "v{from}");

        let backup = migrated.backup.unwrap();
        assert_eq!(backups(dir.path()), vec![backup.clone()]);
        let name = backup.file_name().unwrap().to_str().unwrap().to_owned();
        assert!(
            name.starts_with(&format!("daemon.db.bak-v{from}-")),
            "{name}"
        );
        assert!(<localixd_os::Native as localixd_os::PrivateFiles>::is_private(&backup));
        assert_eq!(version(&backup), i32::try_from(from).unwrap());
        let fixture = fixtures().join(format!("past/v{from}.db"));
        assert_eq!(session_count(&backup), session_count_of_fixture(&fixture));

        let again = SqliteStore::open(&path).unwrap();
        assert_eq!(again.migrated(), None, "a second open does nothing");
        again.close().unwrap();
        assert_eq!(backups(dir.path()).len(), 1, "and keeps no second copy");
    }
}

/// The sessions of a recording, read from a copy so the fixture is never opened for writing.
fn session_count_of_fixture(fixture: &Path) -> i64 {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("daemon.db");
    fs::copy(fixture, &path).unwrap();
    session_count(&path)
}

/// A file made by this daemon and then marked `found`, closed so its WAL is in the file.
fn marked(found: i32) -> (TempDir, PathBuf, Vec<u8>) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("daemon.db");
    SqliteStore::open(&path).unwrap().close().unwrap();
    let conn = Connection::open(&path).unwrap();
    conn.pragma_update(None, "user_version", found).unwrap();
    conn.close().unwrap();
    let bytes = fs::read(&path).unwrap();
    (dir, path, bytes)
}

#[test]
fn a_newer_file_is_refused_untouched_saying_to_update() {
    let newer = STORE_VERSION + 1;
    let (dir, path, before) = marked(i32::try_from(newer).unwrap());
    let error = SqliteStore::open(&path).unwrap_err();
    let text = error.to_string();
    assert!(
        text.contains(&format!(
            "has store version {newer}, written by a newer localixd"
        )),
        "{text}"
    );
    assert!(text.contains(&format!("up to {STORE_VERSION}")), "{text}");
    assert!(text.contains("Update localixd"), "{text}");
    assert!(
        matches!(error, Error::Newer { found, latest, .. } if found == newer && latest == STORE_VERSION)
    );
    assert_eq!(fs::read(&path).unwrap(), before, "the file is untouched");
    assert_eq!(backups(dir.path()), Vec::<PathBuf>::new());
    let port = StoreError::from(error);
    assert!(
        matches!(port, StoreError::Newer { found, latest } if found == newer && latest == STORE_VERSION)
    );
}

#[test]
fn a_version_no_release_wrote_is_refused_untouched() {
    let oldest = i32::try_from(OLDEST_VERSION).unwrap();
    for found in (1..oldest).chain([-1]) {
        let (dir, path, before) = marked(found);
        let error = SqliteStore::open(&path).unwrap_err();
        let text = error.to_string();
        assert!(
            text.contains(&format!("has store version {found}, which no released")),
            "{text}"
        );
        assert!(matches!(error, Error::Unknown { found: was, .. } if was == found));
        assert_eq!(
            fs::read(&path).unwrap(),
            before,
            "{found}: the file is untouched"
        );
        assert_eq!(backups(dir.path()), Vec::<PathBuf>::new());
    }
}

/// A v5 file in which the step to 6 cannot run (a `favorites` table the person made): the step
/// is taken back, the file stays at 5 with its rows and its own table.
#[test]
fn a_step_that_fails_leaves_the_file_at_its_version_with_its_rows() {
    let (dir, path) = copy_of(OLDEST_VERSION);
    Connection::open(&path)
        .unwrap()
        .execute_batch("create table favorites (x)")
        .unwrap();
    let sessions = session_count(&path);
    let error = SqliteStore::open(&path).unwrap_err();
    assert!(matches!(error, Error::Step { to: 6, .. }), "{error}");
    assert_eq!(version(&path), 5);
    assert_eq!(session_count(&path), sessions);
    let columns: i64 = Connection::open(&path)
        .unwrap()
        .query_row(
            "select count(*) from pragma_table_info('favorites')",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(columns, 1, "the person's table is as it was");
    assert_eq!(
        backups(dir.path()).len(),
        1,
        "the copy made before the step stays"
    );
}

/// The folder takes no new file, so the copy cannot be made: nothing is migrated.
// A folder closed to new files by its mode, 0500: Unix's way.
#[cfg(unix)]
#[test]
fn a_copy_that_cannot_be_made_stops_the_migration_before_it_starts() {
    let (dir, path) = copy_of(OLDEST_VERSION);
    // Another connection holds the WAL files open, so SQLite needs no new file in the folder.
    let holder = Connection::open(&path).unwrap();
    let _: i64 = holder
        .query_row("select count(*) from sessions", [], |row| row.get(0))
        .unwrap();
    let before = fs::read(&path).unwrap();
    let mode = <fs::Permissions as std::os::unix::fs::PermissionsExt>::from_mode;
    fs::set_permissions(dir.path(), mode(0o500)).unwrap();
    let opened = SqliteStore::open(&path);
    fs::set_permissions(dir.path(), mode(0o700)).unwrap();
    let error = opened.unwrap_err();
    assert!(matches!(error, Error::Backup { from: 5, .. }), "{error}");
    assert!(
        error.to_string().contains("the file is left as it was"),
        "{error}"
    );
    assert_eq!(fs::read(&path).unwrap(), before);
    assert_eq!(version(&path), 5);
    assert_eq!(backups(dir.path()), Vec::<PathBuf>::new());
}

/// Two daemons open one v5 file at the same moment. Each step runs under the write lock with
/// the version read again, so it runs once: run twice, its `create table` would fail one open.
#[test]
fn two_daemons_opening_one_old_file_migrate_it_once() {
    let (_dir, path) = copy_of(OLDEST_VERSION);
    let start = Barrier::new(2);
    let opened: Vec<Result<SqliteStore, Error>> = std::thread::scope(|scope| {
        let both = [(); 2].map(|()| {
            scope.spawn(|| {
                start.wait();
                SqliteStore::open(&path)
            })
        });
        both.into_iter().map(|one| one.join().unwrap()).collect()
    });
    for store in opened {
        store.unwrap().close().unwrap();
    }
    assert_eq!(dump(&path), golden());
    let expected = recorded(&format!("past/v{OLDEST_VERSION}.json"));
    let mut store = SqliteStore::open(&path).unwrap();
    sessions_read_as_recorded(&mut store, &expected);
}

/// Step 11 puts every task kept before the board in `backlog`, each project's in the order they
/// were made, 2^20 apart, with no note, worker, block, result or step.
#[test]
fn the_board_step_puts_every_task_in_backlog_in_the_order_made() {
    use localixd_contracts::ext::work::WorkColumn;
    let (_dir, path) = copy_of(10);
    let store = SqliteStore::open(&path).unwrap();
    let kept = localixd_contracts::store::Store::work(&store).unwrap();
    assert_ne!(kept.work, Vec::new());
    for project in &kept.projects {
        assert_eq!(
            project.doing_limit.get(),
            1,
            "the limit until a person sets one"
        );
        let mut tasks: Vec<_> = (kept.work.iter())
            .filter(|task| task.project == project.id)
            .collect();
        tasks.sort_by_key(|task| task.order);
        let made: Vec<(u64, &str)> = (tasks.iter())
            .map(|task| (task.made, task.id.as_str()))
            .collect();
        let mut by_made = made.clone();
        by_made.sort_unstable();
        assert_eq!(made, by_made, "in the order made");
        for task in &tasks {
            assert_eq!(task.column, WorkColumn::Backlog);
            assert!(
                task.order > 0 && task.order % (1 << 20) == 0,
                "{}",
                task.order
            );
            assert!(task.note.is_empty() && task.worker.is_none() && task.steps.is_empty());
        }
        let mut orders: Vec<u64> = tasks.iter().map(|task| task.order).collect();
        orders.dedup();
        assert_eq!(orders.len(), tasks.len(), "each its own place");
    }
}
