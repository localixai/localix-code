//! Turns run outside the daemon, seen in the session files of a harness that gives turn marks
//! (LXD-045): a turn runs from the line that begins it to the line that ends it, however long it
//! is silent and whatever it writes between; each end is given once by `sessions/since` with its
//! turn and why, inferred; a file that cannot be read is `unknown`; and a daemon started again
//! reads where the file stands without telling ends it did not see happen.

#![allow(
    clippy::unwrap_used,
    reason = "test code: a broken fixture is the test's failure"
)]

use localixd_contracts::access::DeviceGrant;
use localixd_core::ConnId;
use serde_json::{Value, json};

use crate::driver::{ALPHA, Daemon, ROOT};
use crate::heard::{meta_of, turn_of};

const FILE: &str = "h-0001.jsonl";

/// A marked daemon with three sessions of `alpha` read, a client listening; the list's cursor.
fn marked() -> (Daemon, ConnId, Value) {
    let mut daemon = Daemon::marked();
    for _ in 0..3 {
        daemon.agent(ALPHA).new_session("/work");
    }
    let client = daemon.client(DeviceGrant::owner());
    let page = daemon.list(client, json!({}));
    let cursor = meta_of(&page)["cursor"].clone();
    (daemon, client, cursor)
}

/// The `ai.localix/turn` of the last change told about `h-0001`.
fn last_turn(daemon: &Daemon, client: ConnId) -> Value {
    let id = daemon.id_of(ALPHA, "h-0001").unwrap();
    let changes = daemon.changes(client);
    let change = changes
        .iter()
        .rev()
        .find(|change| change["sessionId"] == id.as_str());
    change.map_or(Value::Null, |change| {
        change["session"]["_meta"]["ai.localix/turn"].clone()
    })
}

/// The turns `sessions/since` gives as ended after `cursor`: each `(turnId, stopReason)`.
fn ended(daemon: &mut Daemon, client: ConnId, cursor: &Value) -> Vec<(Value, Value)> {
    let since = daemon
        .request(
            client,
            "_ai.localix/sessions/since",
            json!({ "cursor": cursor }),
        )
        .unwrap();
    (since["ended"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .iter())
    .inspect(|end| {
        assert_eq!(
            (&end["source"], &end["confidence"]),
            (&json!("observation"), &json!("inferred"))
        );
    })
    .map(|end| (end["turnId"].clone(), end["stopReason"].clone()))
    .collect()
}

#[test]
fn a_long_turn_with_many_tool_calls_runs_until_its_end_line() {
    let (mut daemon, client, cursor) = marked();
    daemon.write(FILE, &[r#"{"type":"start","id":"a"}"#]);
    let running = last_turn(&daemon, client);
    assert_eq!(
        (running["state"].clone(), running["turnId"].clone()),
        (json!("running"), json!("a"))
    );
    assert_eq!(
        (running["source"].clone(), running["confidence"].clone()),
        (json!("observation"), json!("inferred"))
    );
    let told = daemon.changes(client).len();
    for call in 0..5 {
        let line = format!(r#"{{"type":"tool","n":{call}}}"#);
        daemon.write(FILE, &[&line]);
    }
    daemon.tick(3_600_000);
    let id = daemon.id_of(ALPHA, "h-0001").unwrap();
    let listed = daemon.list_all(client);
    let entry = listed
        .iter()
        .find(|entry| entry["sessionId"] == id.as_str())
        .unwrap();
    assert_eq!(turn_of(entry), "running", "an hour of silence ends nothing");
    assert!(
        daemon.changes(client)[told..]
            .iter()
            .all(|change| change["session"]["_meta"]["ai.localix/turn"]["state"] == "running")
    );
    daemon.write(FILE, &[r#"{"type":"done","id":"a"}"#]);
    let idle = last_turn(&daemon, client);
    assert_eq!(
        (idle["state"].clone(), idle["stopReason"].clone()),
        (json!("idle"), json!("end_turn"))
    );
    assert_eq!(
        ended(&mut daemon, client, &cursor),
        vec![(json!("a"), json!("end_turn"))]
    );
}

#[test]
fn two_turns_in_a_row_and_a_cancel_each_end_once() {
    let (mut daemon, client, cursor) = marked();
    // The watch says a write within a second: the first read of a file comes after its first
    // line. A first read tells no end, as it cannot know when one was written.
    daemon.write(FILE, &[r#"{"type":"start","id":"a"}"#]);
    daemon.write(FILE, &[r#"{"type":"done","id":"a"}"#]);
    // An answer of several parts says its end in each: one end.
    daemon.write(FILE, &[r#"{"type":"done","id":"a"}"#]);
    daemon.write(FILE, &[r#"{"type":"start","id":"b"}"#]);
    daemon.write(FILE, &[r#"{"type":"stop","id":"b"}"#]);
    let ends = ended(&mut daemon, client, &cursor);
    assert_eq!(
        ends,
        vec![
            (json!("a"), json!("end_turn")),
            (json!("b"), json!("cancelled"))
        ]
    );
    assert_eq!(last_turn(&daemon, client)["stopReason"], "cancelled");
}

#[test]
fn a_file_that_cannot_be_read_is_unknown_and_a_restart_tells_no_old_end() {
    let (mut daemon, client, _) = marked();
    daemon.write(FILE, &[r#"{"type":"start","id":"a"}"#]);
    daemon.files.remove(&format!("{ROOT}/{FILE}"));
    daemon.say(&[FILE.to_owned()]);
    assert_eq!(
        last_turn(&daemon, client)["state"],
        "unknown",
        "no longer seen"
    );

    // A daemon started again finds a file whose turn `a` ended and `b` runs: `b` is shown, and
    // `a`'s end, which this daemon did not see happen, is not told.
    let (mut fresh, client, cursor) = marked();
    fresh.replace(
        FILE,
        &[
            r#"{"type":"start","id":"a"}"#,
            r#"{"type":"done","id":"a"}"#,
            r#"{"type":"start","id":"b"}"#,
        ],
    );
    fresh.say(&[FILE.to_owned()]);
    assert_eq!(last_turn(&fresh, client)["turnId"], "b");
    assert_eq!(ended(&mut fresh, client, &cursor), vec![]);
    fresh.write(FILE, &[r#"{"type":"done","id":"b"}"#]);
    assert_eq!(
        ended(&mut fresh, client, &cursor),
        vec![(json!("b"), json!("end_turn"))]
    );
}
