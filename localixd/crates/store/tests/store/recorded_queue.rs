//! The queues of a recording read back (`recorded_format.rs`, `migrations.rs`): each prompt that
//! waits by its place, and each spent key by when it is forgotten, as the recording's JSON says
//! them, the damaged rows as nothing; and what one write does, whole or not at all.

use localixd_contracts::ext::queue::PromptKey;
use localixd_contracts::ids::{DeviceId, SessionId};
use localixd_contracts::store::{QueueRow, QueueWrite, Store};
use localixd_store::SqliteStore;
use serde_json::{Value, json};

use super::port::harness;

/// The queues as recorded; a recording of a format before step 14 has none.
pub(crate) fn queues_read_as_recorded(store: &SqliteStore, expected: &Value) {
    let kept = Store::queues(store).unwrap();
    let rows: Vec<Value> = (kept.rows.iter())
        .map(|row| {
            json!({ "session": row.session.as_str(), "key": row.key.as_str(), "place": row.place,
                "device": row.device.as_str(), "at": row.at, "prompt": row.prompt,
                "going": row.going })
        })
        .collect();
    let spent: Vec<Value> = (kept.spent.iter())
        .map(
            |key| json!({ "key": key.key.as_str(), "sent": key.sent, "keptUntil": key.kept_until }),
        )
        .collect();
    for (key, read) in [("queue", rows), ("queueSpent", spent)] {
        let recorded = expected.get(key).cloned().unwrap_or_else(|| json!([]));
        assert_eq!(Value::from(read), recorded, "{key}");
    }
}

fn key(name: &str) -> PromptKey {
    PromptKey::try_from(name.to_owned()).unwrap()
}

fn row(session: &SessionId, name: &str, place: i64) -> QueueRow {
    QueueRow {
        session: session.clone(),
        key: key(name),
        place,
        device: DeviceId::local(),
        at: 5,
        prompt: json!([{ "type": "text", "text": name }]),
        going: false,
    }
}

fn write(session: &SessionId, now: u64) -> QueueWrite {
    QueueWrite {
        session: session.clone(),
        gone: Vec::new(),
        put: None,
        moved: Vec::new(),
        now,
        kept_until: now + 100,
    }
}

/// The keys that wait, in their order, and those spent.
fn keys(store: &SqliteStore) -> (Vec<String>, Vec<String>) {
    let kept = Store::queues(store).unwrap();
    let rows = kept.rows.iter().map(|row| row.key.to_string()).collect();
    (rows, kept.spent.iter().map(|k| k.key.to_string()).collect())
}

#[test]
fn one_write_puts_moves_and_takes_out_and_keeps_the_keys_that_left_for_their_time() {
    let mut store = SqliteStore::open_in_memory().unwrap();
    let id = store.id_for(&harness("codex"), "h", "/p").unwrap();
    for (at, name) in ["a", "b"].into_iter().enumerate() {
        let put = Some(row(&id, name, i64::try_from(at).unwrap()));
        let change = QueueWrite {
            put,
            ..write(&id, 0)
        };
        Store::save_queue(&mut store, &change).unwrap();
    }
    let change = QueueWrite {
        gone: vec![(key("a"), false)],
        put: Some(row(&id, "a2", 0)),
        moved: vec![(key("b"), -1, true)],
        ..write(&id, 10)
    };
    Store::save_queue(&mut store, &change).unwrap();
    let (waits, spent) = keys(&store);
    assert_eq!(
        (waits, spent),
        (vec!["b".into(), "a2".into()], vec!["a".into()])
    );
    let kept = Store::queues(&store).unwrap();
    assert!(kept.rows[0].going);
    // Past its time a key is forgotten by the next write.
    Store::save_queue(&mut store, &write(&id, 111)).unwrap();
    assert_eq!(keys(&store).1, Vec::<String>::new());
}

#[test]
fn a_write_refused_changes_nothing_and_a_session_takes_its_queue_with_it() {
    let mut store = SqliteStore::open_in_memory().unwrap();
    let id = store.id_for(&harness("codex"), "h", "/p").unwrap();
    let put = |name: &str| QueueWrite {
        put: Some(row(&id, name, 0)),
        ..write(&id, 0)
    };
    Store::save_queue(&mut store, &put("a")).unwrap();
    // The same key again is refused whole: what it would have taken out stays.
    let twice = QueueWrite {
        gone: vec![(key("b"), true)],
        ..put("a")
    };
    assert!(Store::save_queue(&mut store, &twice).is_err());
    assert_eq!(keys(&store), (vec!["a".into()], vec![]));
    let stranger = SessionId::new("none".to_owned());
    let of_none = QueueWrite {
        put: Some(row(&stranger, "x", 0)),
        ..write(&stranger, 0)
    };
    assert!(Store::save_queue(&mut store, &of_none).is_err());
    let sent = QueueWrite {
        gone: vec![(key("c"), true)],
        ..write(&id, 0)
    };
    Store::save_queue(&mut store, &sent).unwrap();
    store.remove(&id).unwrap();
    assert_eq!(keys(&store), (vec![], vec![]));
}

#[test]
fn a_chat_whose_only_message_waits_is_listed_and_one_never_written_in_is_not() {
    let mut store = SqliteStore::open_in_memory().unwrap();
    // Neither is kept by its agent: the first message of one was refused, or cut off on its way.
    let waits = store.id_for(&harness("codex"), "waits", "/p").unwrap();
    store.id_for(&harness("codex"), "empty", "/p").unwrap();
    let put = QueueWrite {
        put: Some(row(&waits, "a", 0)),
        ..write(&waits, 0)
    };
    Store::save_queue(&mut store, &put).unwrap();
    let listed = |store: &SqliteStore| -> Vec<SessionId> {
        let records = store.listed().unwrap().into_iter();
        records.map(|record| record.id).collect()
    };
    assert_eq!(listed(&store), std::slice::from_ref(&waits));
    // Taken out, nothing of it is left to list.
    let gone = QueueWrite {
        gone: vec![(key("a"), false)],
        ..write(&waits, 1)
    };
    Store::save_queue(&mut store, &gone).unwrap();
    assert_eq!(listed(&store), Vec::<SessionId>::new());
}

/// Whether `words` are anywhere in the file at `path` or in its write-ahead log.
fn holds(path: &std::path::Path, words: &str) -> bool {
    let log = path.with_extension("db-wal");
    [path, &log].into_iter().any(|file| {
        let bytes = std::fs::read(file).unwrap_or_default();
        bytes.windows(words.len()).any(|at| at == words.as_bytes())
    })
}

#[test]
fn a_prompt_that_left_is_in_the_file_no_more_while_the_daemon_runs() {
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("daemon.db");
    let mut store = SqliteStore::open(&path).unwrap();
    let id = store.id_for(&harness("codex"), "h", "/p").unwrap();
    // Short, and long enough to have pages of its own.
    let long = "zebra-crossing ".repeat(2_000);
    for (at, words) in ["quagga-in-the-rain", long.as_str(), "okapi-stays"]
        .into_iter()
        .enumerate()
    {
        let name = format!("k{at}");
        let row = QueueRow {
            prompt: json!([{ "type": "text", "text": words }]),
            ..row(&id, &name, i64::try_from(at).unwrap())
        };
        let put = QueueWrite {
            put: Some(row),
            ..write(&id, 0)
        };
        Store::save_queue(&mut store, &put).unwrap();
    }
    assert!(holds(&path, "quagga-in-the-rain") && holds(&path, "zebra-crossing"));
    let left = QueueWrite {
        gone: vec![(key("k0"), true), (key("k1"), false)],
        ..write(&id, 1)
    };
    Store::save_queue(&mut store, &left).unwrap();
    assert!(!holds(&path, "quagga-in-the-rain"), "sent");
    assert!(!holds(&path, "zebra-crossing"), "taken out");
    assert!(holds(&path, "okapi-stays"), "what waits stays");
    store.remove(&id).unwrap();
    assert!(!holds(&path, "okapi-stays"), "deleted with its chat");
}
