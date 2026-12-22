//! The list as a start reads it on a machine with more chats than it takes (S6): the ones the
//! person wrote in last are read, in whatever order the file holds them.

use localixd_store::SqliteStore;
use rusqlite::Connection;

/// The most chats a start reads.
const MOST: usize = 20_000;

#[test]
fn past_the_most_a_start_reads_the_newest_chats_are_listed() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("daemon.db");
    SqliteStore::open(&path).unwrap().close().unwrap();
    // `chat-1` is the oldest written, first in the file. The last two were never prompted, only
    // titled: one made after every other chat, one before them all.
    let by_hand = Connection::open(&path).unwrap();
    by_hand
        .execute_batch(
            "with recursive n(i) as (select 1 union all select i + 1 from n where i < 20001) \
             insert into sessions (id, harness, harness_session, cwd, kept, origin, created_at, \
             prompted_at) select 'chat-' || i, 'codex', 's' || i, '/p', 1, 'made', 1, 1000 + i \
             from n; \
             insert into sessions (id, harness, harness_session, cwd, kept, origin, created_at, \
             auto_title) values ('made-last', 'codex', 'l', '/p', 1, 'made', 90000, 'Last'), \
             ('made-first', 'codex', 'f', '/p', 1, 'made', 2, 'First');",
        )
        .unwrap();
    drop(by_hand);

    let listed = SqliteStore::open(&path).unwrap().listed().unwrap();
    let has = |id: &str| listed.iter().any(|record| record.id.as_str() == id);
    assert_eq!(listed.len(), MOST);
    assert!(has("chat-20001"), "the last one written in is missing");
    assert!(has("made-last"), "the last one made is missing");
    assert!(has("chat-3"), "the oldest that still fits is missing");
    assert!(
        !has("chat-2") && !has("made-first"),
        "an older one took a place"
    );
}
