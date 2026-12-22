//! A session an agent had of its own, kept as `found` by a daemon that still read the agents'
//! lists (LXD-051): this daemon makes no such row, but a machine's file may hold thousands. Each
//! is still read, keeps its id and where it came from whatever is asked of it, and is never
//! listed. The row is put into the file by hand, as nothing here writes one.

use localixd_contracts::ids::SessionId;
use localixd_contracts::meta::SessionOrigin;
use localixd_contracts::store::Mark;
use localixd_store::SqliteStore;
use rusqlite::Connection;

use super::port::harness;

#[test]
fn a_session_found_before_is_read_and_stays_found_and_is_never_listed() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("daemon.db");
    SqliteStore::open(&path).unwrap().close().unwrap();
    let by_hand = Connection::open(&path).unwrap();
    by_hand
        .execute(
            "insert into sessions (id, harness, harness_session, cwd, kept, origin) \
             values ('id-1', 'codex', 'outside', '/p', 1, 'found')",
            [],
        )
        .unwrap();
    drop(by_hand);

    let mut store = SqliteStore::open(&path).unwrap();
    let id = SessionId::new("id-1".to_owned());
    let record = store.get(&id).unwrap().unwrap();
    assert_eq!(record.origin, SessionOrigin::Found);
    assert_eq!(
        (record.harness, record.harness_session.as_str()),
        (harness("codex"), "outside")
    );
    assert_eq!((record.cwd.as_str(), record.kept), ("/p", true));

    // A client asks an id for it: the one it has, and it is not made the daemon's.
    let asked = store.id_for(&harness("codex"), "outside", "/elsewhere");
    assert_eq!(asked.unwrap(), id);
    store.keep(&id).unwrap();
    store.rename(&id, "Mine now").unwrap();
    store.mark(&id, &Mark::Prompted(1)).unwrap();
    assert!(store.listed().unwrap().is_empty(), "never listed");
    store.rebind(&id, &harness("claude-code"), "moved").unwrap();
    let record = store.get(&id).unwrap().unwrap();
    assert_eq!(record.origin, SessionOrigin::Found);
    assert_eq!(record.title.as_deref(), Some("Mine now"));
}
