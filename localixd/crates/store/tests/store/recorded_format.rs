//! A `daemon.db` in the store's current format (`tests/fixtures/recorded-format.db`:
//! `STORE_VERSION` 16, the tables `sessions`, `harness_facts`, `favorites`, `prefs`, `projects`,
//! `project_ids`, `work`, `work_receipts`, `work_resources`, `work_steps`, `queue` and
//! `queue_spent`, WAL) opens here with
//! every id, record and fact as `tests/fixtures/recorded-format.json` says it reads back: a
//! machine's file keeps every session id a client holds across a new build, and the facts'
//! validity rule agrees with the typed reading here, damaged rows included (a row that is not
//! JSON, a row of the wrong shape).
//!
//! The file holds a system session left by an ended daemon (step 15), an application's own dialog (step 16), three sessions (one titled, one rebound to another harness's session and so not
//! kept by it, two kept), one
//! removed, facts for two harnesses (options learned at a version, sign-in methods, saved in two
//! steps), the models starred (one taken away again, one row damaged by hand), the settings kept
//! (one set twice, one removed, a row whose key is no key and one whose value is no JSON), the
//! projects opened (one pinned later and opened again, one forgotten, three rows damaged by hand:
//! an empty path, a negative moment, a `repo` neither 0 nor 1), two harness rows damaged by
//! hand, and the work: two project identities (one more with no id and one with a negative
//! moment, damaged), three tasks (one renamed with its chat, one archived, one in the other
//! project; one with no revision, one with a negative moment and one whose chat's harness does
//! not parse, damaged), their links (a file, a branch of the root's repository and one of a
//! repository under it, a terminal; a path with a `..` part, a branch Git refuses and a link of
//! no task, damaged), the board (a project's limit, and one of 0, damaged; a task in `doing` held
//! by a worker, blocked, with a note of two lines and its steps by the person, a worker and the
//! agent; one handed in; a column no build knows, a worker named `person` and a negative place,
//! damaged; steps with a negative moment, an actor no build knows, a device that does not parse,
//! a column no build knows, a worker named `agent`, and a step of no task, damaged) and two
//! receipts (one
//! of a device that is no device and one with a negative moment, damaged); and one session's queue
//! (two prompts, one marked as on its way and moved first; five damaged: no key, a device that is
//! none, a negative moment, no JSON, JSON of another shape) with two spent keys (one more with a
//! negative moment, damaged). It is the current format's contract: a change to the format is a new step
//! and a new recorded file, made by hand and reviewed, the one before kept in `past/` for the
//! migration tests (`migrations.rs`, `tests/fixtures/README.md`). The checks of a recording are
//! shared with those tests, which hold a migrated file to its own recording.

use std::fs;
use std::path::Path;

use localixd_contracts::ids::SessionId;
use localixd_contracts::store::Store;
use localixd_store::SqliteStore;
use serde_json::{Value, json};

use super::port::{FullStore, harness};

pub(super) fn fixtures() -> &'static Path {
    Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures"))
}

/// The answers recorded in `name` (a JSON file under the fixtures).
pub(super) fn recorded(name: &str) -> Value {
    serde_json::from_slice(&fs::read(fixtures().join(name)).unwrap()).unwrap()
}

/// The recorded answers, and the store opened on a copy of the recorded file.
fn opened() -> (Value, SqliteStore, tempfile::TempDir) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("daemon.db");
    fs::copy(fixtures().join("recorded-format.db"), &path).unwrap();
    (
        recorded("recorded-format.json"),
        SqliteStore::open(&path).unwrap(),
        dir,
    )
}

fn text<'a>(value: &'a Value, key: &str) -> &'a str {
    value[key].as_str().unwrap()
}

/// Every recorded session reads back with its harness, folder, title, kept mark and origin, its id stays
/// its harness session's, and the removed one is gone.
pub(super) fn sessions_read_as_recorded(store: &mut SqliteStore, expected: &Value) {
    for recorded in expected["sessions"].as_array().unwrap() {
        let id = SessionId::new(text(recorded, "id").to_owned());
        let record = store.get(&id).unwrap().unwrap();
        assert_eq!(record.harness.as_str(), text(recorded, "harness"));
        assert_eq!(record.harness_session, text(recorded, "harnessSession"));
        assert_eq!(record.cwd, text(recorded, "cwd"));
        assert_eq!(record.title.as_deref(), recorded["title"].as_str());
        assert_eq!(Some(record.kept), recorded["kept"].as_bool());
        // Where it came from: as recorded, and `unknown` for a recording before step 12.
        let origin = recorded["origin"].as_str().unwrap_or("unknown");
        assert_eq!(serde_json::to_value(record.origin).unwrap(), origin);
        // What the list shows (step 13): as recorded, and nothing known before it.
        let moment = |key: &str| recorded[key].as_u64();
        assert_eq!(
            record.listed.auto_title.as_deref(),
            recorded["autoTitle"].as_str()
        );
        assert_eq!(record.listed.created_at, moment("createdAt"));
        assert_eq!(record.listed.prompted_at, moment("promptedAt"));
        assert_eq!(record.listed.message_at, moment("messageAt"));
        // The id stays the harness session's: seen again, it is not made anew.
        let again = store
            .id_for(&record.harness, &record.harness_session, "/elsewhere")
            .unwrap();
        assert_eq!(again, id);
    }
    // The list is the sessions made here and kept, as recorded (`listed`), in no order.
    let mut listed: Vec<String> = store
        .listed()
        .unwrap()
        .into_iter()
        .map(|r| r.id.as_str().to_owned())
        .collect();
    listed.sort();
    let mut want: Vec<String> = expected["listed"].as_array().map_or_else(Vec::new, |ids| {
        ids.iter()
            .map(|id| id.as_str().unwrap().to_owned())
            .collect()
    });
    want.sort();
    assert_eq!(listed, want);
    leftover_read_as_recorded(store, expected);
    let removed = SessionId::new(text(expected, "removed").to_owned());
    assert_eq!(store.get(&removed).unwrap(), None);
}

/// The system sessions (step 15) and the applications' dialogs (step 16) are told of apart; a
/// recording before them has none.
fn leftover_read_as_recorded(store: &SqliteStore, expected: &Value) {
    let left = store.leftover().unwrap();
    let left: Vec<Value> = left.iter().map(|r| r.id.as_str().into()).collect();
    let none = json!([]);
    let want = expected.get("leftover").unwrap_or(&none);
    assert_eq!(&Value::Array(left), want);
    let asides = store.asides().unwrap();
    let asides: Vec<Value> = asides.iter().map(|id| id.as_str().into()).collect();
    assert_eq!(
        &Value::Array(asides),
        expected.get("asides").unwrap_or(&none)
    );
}

/// Every harness's facts read as recorded, damaged rows and a harness never seen as nothing known.
pub(super) fn facts_read_as_recorded(store: &SqliteStore, expected: &Value) {
    for (name, recorded) in expected["facts"].as_object().unwrap() {
        let facts = FullStore::facts(store, &harness(name)).unwrap();
        assert_eq!(&serde_json::to_value(&facts).unwrap(), recorded, "{name}");
    }
}

/// The starred models in their order; a recording of a format before `favorites` has none.
pub(super) fn favorites_read_as_recorded(store: &SqliteStore, expected: &Value) {
    let read: Vec<String> = Store::favorites(store)
        .unwrap()
        .iter()
        .map(|value| value.as_str().to_owned())
        .collect();
    let recorded: Vec<String> = expected["favorites"]
        .as_array()
        .map_or_else(Vec::new, |values| {
            values
                .iter()
                .map(|value| value.as_str().unwrap().to_owned())
                .collect()
        });
    assert_eq!(read, recorded, "the row damaged by hand reads as nothing");
}

/// The settings by key; a recording of a format before `prefs` has none.
pub(super) fn prefs_read_as_recorded(store: &SqliteStore, expected: &Value) {
    let read = serde_json::to_value(Store::prefs(store).unwrap()).unwrap();
    let recorded = expected.get("prefs").cloned().unwrap_or_else(|| json!({}));
    assert_eq!(read, recorded, "the rows damaged by hand read as nothing");
}

/// The projects by path; a recording of a format before `projects` has none.
pub(super) fn projects_read_as_recorded(store: &SqliteStore, expected: &Value) {
    let mut read = Store::projects(store).unwrap();
    read.sort();
    let read: Vec<Value> = read
        .iter()
        .map(|project| {
            let mut row = json!({
                "path": project.path,
                "opened": project.opened,
                "repo": project.repo,
            });
            if let Some(place) = project.pinned {
                row["pinned"] = json!(place);
            }
            row
        })
        .collect();
    let recorded = expected
        .get("projects")
        .cloned()
        .unwrap_or_else(|| json!([]));
    assert_eq!(
        Value::from(read),
        recorded,
        "the rows damaged by hand read as nothing"
    );
}

pub(super) use super::recorded_queue::queues_read_as_recorded;
pub(super) use super::recorded_work::work_read_as_recorded;

#[test]
fn every_session_reads_as_recorded() {
    let (expected, mut store, _dir) = opened();
    sessions_read_as_recorded(&mut store, &expected);
}

#[test]
fn every_harness_has_the_recorded_facts() {
    let (expected, store, _dir) = opened();
    facts_read_as_recorded(&store, &expected);
}

#[test]
fn the_favorites_read_as_recorded_in_their_order() {
    let (expected, store, _dir) = opened();
    favorites_read_as_recorded(&store, &expected);
}

#[test]
fn the_prefs_read_as_recorded() {
    let (expected, store, _dir) = opened();
    prefs_read_as_recorded(&store, &expected);
}

#[test]
fn the_projects_read_as_recorded() {
    let (expected, store, _dir) = opened();
    projects_read_as_recorded(&store, &expected);
}

#[test]
fn the_work_reads_as_recorded() {
    let (expected, store, _dir) = opened();
    work_read_as_recorded(&store, &expected);
}

#[test]
fn the_queues_read_as_recorded() {
    let (expected, store, _dir) = opened();
    queues_read_as_recorded(&store, &expected);
}

#[test]
fn the_current_recording_is_not_migrated() {
    let (_expected, store, dir) = opened();
    assert_eq!(store.migrated(), None);
    assert_eq!(
        fs::read_dir(dir.path()).unwrap().count(),
        3,
        "the file, its WAL and shm"
    );
}

#[test]
fn a_recorded_file_takes_new_writes() {
    let (_expected, mut store, dir) = opened();
    let id = store.id_for(&harness("codex"), "new", "/p").unwrap();
    store.close().unwrap();
    let again = SqliteStore::open(&dir.path().join("daemon.db")).unwrap();
    assert_eq!(again.get(&id).unwrap().unwrap().harness_session, "new");
}
