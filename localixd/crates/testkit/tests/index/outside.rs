//! Writes made outside the daemon, heard from the harness's sessions folder: the session written is
//! read again and told alone, shown `unknown` by a harness whose files mark no turns (a write does
//! not say a turn runs, and silence never says one ended), and sessions made or deleted outside are
//! told so.

#![allow(
    clippy::unwrap_used,
    reason = "test code: a broken fixture is the test's failure"
)]

use serde_json::json;

use crate::driver::{ALPHA, Daemon, harness};
use crate::heard::turn_of;
use crate::{ids, owner};

/// Six sessions of `alpha` read, a client listening, its changes so far forgotten.
fn following() -> (Daemon, localixd_core::ConnId) {
    let mut daemon = Daemon::new();
    for _ in 0..6 {
        daemon.agent(ALPHA).new_session("/work");
    }
    let client = daemon.client(owner());
    assert!(
        daemon.followed.contains(&harness(ALPHA)),
        "followed from the first connection"
    );
    daemon.list(client, json!({}));
    (daemon, client)
}

#[test]
fn a_session_written_outside_is_read_again_and_only_it_is_told() {
    let (mut daemon, client) = following();
    let before = daemon.changes(client).len();
    let asked = daemon.lists_asked[&harness(ALPHA)];
    // The oldest session is continued in the harness's own command line.
    daemon.agent(ALPHA).continued("h-0001", "From the terminal");
    daemon.say(&["h-0001.jsonl".to_owned()]);
    let changes = daemon.changes(client)[before..].to_vec();
    assert_eq!(changes.len(), 1);
    assert_eq!(changes[0]["op"], "updated");
    assert_eq!(changes[0]["session"]["title"], "From the terminal");
    assert_eq!(turn_of(&changes[0]["session"]), "unknown");
    // It is now the newest: one page was read to find it.
    assert_eq!(daemon.lists_asked[&harness(ALPHA)], asked + 1);
    // An hour of silence says nothing: no change is told, nothing is asked.
    daemon.tick(3_600_000);
    assert_eq!(
        daemon.changes(client).len(),
        before + 1,
        "silence ends nothing"
    );
    assert_eq!(daemon.lists_asked[&harness(ALPHA)], asked + 1);
    assert!(
        daemon.core.next_due().is_none(),
        "no moment of quiet is waited for"
    );
}

#[test]
fn a_session_made_and_one_deleted_outside_are_told_as_made_and_deleted() {
    let (mut daemon, client) = following();
    let before = daemon.changes(client).len();
    let made = daemon.agent(ALPHA).new_session("/work");
    daemon.say(&[format!("{made}.jsonl")]);
    let changes = daemon.changes(client)[before..].to_vec();
    assert_eq!(changes[0]["op"], "created");
    assert_eq!(changes[0]["session"]["cwd"], "/work");
    assert_eq!(turn_of(&changes[0]["session"]), "unknown");
    let gone = daemon.id_of(ALPHA, "h-0002").unwrap();
    daemon.agent(ALPHA).deleted("h-0002");
    daemon.say(&["h-0002.jsonl".to_owned()]);
    let last = daemon.changes(client).last().cloned().unwrap();
    assert_eq!(last["op"], "deleted");
    assert_eq!(last["sessionId"], gone.as_str());
    assert!(last.get("session").is_none());
    let listed = ids(&daemon.list_all(client));
    assert!(!listed.contains(&gone.as_str().to_owned()));
}

#[test]
fn activity_timestamp_overrides_polluted_mtime_and_suppresses_spurious_moves() {
    let mut marks = crate::files::marks();
    marks.activity = Some(vec!["timestamp".to_owned()]);
    let rules = localixd_core::sessions::Rules {
        turns: Some(marks),
        ..localixd_core::sessions::Rules::default()
    };
    let mut daemon =
        Daemon::with_rules(std::collections::BTreeMap::from([(harness(ALPHA), rules)]));
    let old_h = daemon.agent(ALPHA).new_session("/work");
    let new_h = daemon.agent(ALPHA).new_session("/work");
    // Write real timestamps into the two session files: old_h is 18 days older, even though the
    // harness will report a newer mtime for old_h after a metadata flush.
    daemon.replace(
        &format!("{old_h}.jsonl"),
        &[
            r#"{"type":"user","timestamp":"2026-11-30T20:52:45.034Z"}"#,
            r#"{"type":"cost-state","sessionId":"old"}"#,
        ],
    );
    daemon.replace(
        &format!("{new_h}.jsonl"),
        &[r#"{"type":"user","timestamp":"2026-12-18T09:05:20Z"}"#],
    );
    // Harness reports polluted mtime for old_h (newer than new_h).
    daemon.agent(ALPHA).continued(&old_h, "Old session");
    let client = daemon.client(owner());
    daemon.list(client, json!({}));
    let all = daemon.list_all(client);
    let old_id = daemon.id_of(ALPHA, &old_h).unwrap();
    let new_id = daemon.id_of(ALPHA, &new_h).unwrap();
    // new_h must sort ahead of old_h despite old_h having a newer harness updatedAt, and its
    // whole-second timestamp is normalized to UTC milliseconds.
    assert_eq!(all[0]["sessionId"], new_id.as_str());
    assert_eq!(all[0]["updatedAt"], "2026-12-18T09:05:20.000Z");
    assert_eq!(all[1]["sessionId"], old_id.as_str());
    assert_eq!(all[1]["updatedAt"], "2026-11-30T20:52:45.034Z");

    // Another metadata write without a timestamp bumps harness updatedAt again: no update emitted,
    // and order stays unchanged.
    let changes_before = daemon.changes(client).len();
    daemon.agent(ALPHA).continued(&old_h, "Old session");
    daemon.write(
        &format!("{old_h}.jsonl"),
        &[r#"{"type":"api-request-route","sessionId":"old"}"#],
    );
    assert_eq!(
        daemon.changes(client).len(),
        changes_before,
        "non-timestamped flush must not emit a spurious updated event"
    );
    let after = daemon.list_all(client);
    assert_eq!(after[0]["sessionId"], new_id.as_str());
    assert_eq!(after[1]["sessionId"], old_id.as_str());
}
