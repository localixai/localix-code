//! Tests of `status`: the records the daemon tells read as the terminal's status, each set in
//! place of the last, and what is done kept until the person types in the terminal.

use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

use serde_json::json;

use super::super::super::status::{Asks, Doing};
use super::super::Session;
use super::super::tests::{open, tell, until};
use crate::surface::Surface;

fn states(session: &Session) -> Vec<(String, Doing)> {
    (session.program_status().into_iter())
        .map(|row| (row.id, row.state))
        .collect()
}

#[test]
fn a_report_is_read_as_the_terminals_status() {
    let (daemon, session) = open("sleep 30");
    let records = json!([{ "state": "working", "app": "claude-code", "progress": 130 },
        { "id": "a", "state": "blocked", "needs": "permission" }]);
    tell(&daemon, &session, "status", json!({ "status": records }));
    until(|| session.program_status().len() == 2);
    let rows = session.program_status();
    let root = &rows[0];
    assert_eq!(
        (root.state, root.app.as_deref(), root.progress),
        (Doing::Working, Some("claude-code"), Some(100))
    );
    assert_eq!(
        (rows[1].state, rows[1].asks),
        (Doing::Blocked, Some(Asks::Permission))
    );
}

#[test]
fn each_set_told_takes_the_place_of_the_last_and_is_heard_once() {
    let (daemon, session) = open("sleep 30");
    let heard = Arc::new(AtomicUsize::new(0));
    let told = Arc::clone(&heard);
    session.on_status(move || {
        told.fetch_add(1, Ordering::SeqCst);
    });
    let set = |records| json!({ "status": records });
    tell(
        &daemon,
        &session,
        "status",
        set(json!([{ "id": "a", "state": "working" }])),
    );
    until(|| states(&session) == [("a".to_owned(), Doing::Working)]);
    tell(
        &daemon,
        &session,
        "status",
        set(json!([{ "id": "b", "state": "error" }])),
    );
    until(|| states(&session) == [("b".to_owned(), Doing::Error)]);
    assert_eq!(heard.load(Ordering::SeqCst), 2);
    tell(&daemon, &session, "status", set(json!([])));
    until(|| states(&session).is_empty());
}

#[test]
fn what_is_done_stays_until_the_person_types_in_the_terminal() {
    let (daemon, session) = open("cat");
    let done = json!({ "status": [{ "state": "done", "app": "claude-code" }] });
    tell(&daemon, &session, "status", done);
    until(|| states(&session) == [(String::new(), Doing::Done)]);
    Surface::text(&session, "y");
    assert!(states(&session).is_empty());
}
