//! Tests of `terminals`: what a terminal's program says of its state (its status records, as
//! localixd reads them and tells them) as the Event Center shows it: what waits for the person
//! and what failed want them, what is done is listed quietly, and what is at work or at rest is
//! no event.

use serde_json::{Value, json};

use super::super::Kind;
use super::super::tests::shown;
use crate::desk::tests::{caller, desk};
use crate::desk::{Call, Desk};
use crate::surface::Surface;
use crate::testing::Scratch;

/// Within a while, `want` of what `read` gives; what it gave last, if never.
fn soon<T: std::fmt::Debug>(read: impl Fn() -> T, want: impl Fn(&T) -> bool) -> T {
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(15);
    loop {
        let now = read();
        if want(&now) || std::time::Instant::now() > deadline {
            return now;
        }
        crate::backoff(std::time::Duration::from_millis(50));
    }
}

/// Terminal t1 of `desk`, opened for `me`, its program's status records `records` as localixd
/// tells them.
fn reporting(desk: &Desk, me: &Call, records: &Value) {
    let open = json!({"action": "open", "kind": "terminal", "command": "printf ready; sleep 20",
        "wait_for": "ready"});
    desk.window(me, &open).unwrap();
    report(desk, records);
}

/// localixd tells terminal t1's records `records`, every one its program reports now.
fn report(desk: &Desk, records: &Value) {
    let session = desk.session(1).unwrap();
    crate::testing::tell(&session, "status", json!({ "status": records }));
}

#[test]
fn a_program_that_waits_for_the_person_is_one_line_on_its_terminal_named_by_its_app() {
    let (desk, scratch) = (desk(), Scratch::new());
    let mine = caller(&desk, scratch.path(), Some("me"));
    let me = mine.call();
    let records = json!([
        { "state": "blocked", "app": "claude-code", "needs": "permission",
            "message": "approve Bash: touch /tmp/x" },
        { "id": "a1", "state": "working", "app": "claude-code", "title": "a background agent" },
    ]);
    reporting(&desk, &me, &records);
    let events = shown(&desk);
    assert_eq!(events.len(), 1, "what is at work is no event: {events:?}");
    let asks = &events[0];
    assert_eq!((asks.kind, asks.tab.as_str()), (Kind::Waiting, "t1"));
    // The title is the terminal's own, so a program never speaks as the app: the name it gives
    // itself is in the detail.
    assert!(asks.title.starts_with("printf "), "{}", asks.title);
    assert_eq!(asks.detail, "Claude Code · approve Bash: touch /tmp/x");
    assert_eq!(
        asks.words, "approve Bash: touch /tmp/x",
        "its tab waits with it"
    );
    assert_eq!(asks.labels(), ["Show", "Dismiss"]);
    desk.shutdown();
}

#[test]
fn what_a_program_waits_for_is_said_when_it_gives_no_words() {
    let (desk, scratch) = (desk(), Scratch::new());
    let mine = caller(&desk, scratch.path(), Some("me"));
    let me = mine.call();
    let records = json!([
        { "state": "blocked", "app": "codex", "needs": "question" },
        { "id": "a", "state": "blocked", "app": "codex", "needs": "permission" },
        { "id": "b", "state": "blocked", "app": "codex", "needs": "auth" },
        { "id": "c", "state": "blocked", "app": "codex" },
    ]);
    reporting(&desk, &me, &records);
    let mut said: Vec<String> = (shown(&desk).into_iter())
        .map(|event| event.detail)
        .collect();
    said.sort();
    assert_eq!(
        said,
        [
            "Codex · Has a question",
            "Codex · Needs approval",
            "Codex · Needs you to sign in",
            "Codex · Waits for you",
        ]
    );
    desk.shutdown();
}

#[test]
fn a_failure_wants_the_person_and_what_is_done_is_listed_quietly_until_they_type() {
    let (desk, scratch) = (desk(), Scratch::new());
    let mine = caller(&desk, scratch.path(), Some("me"));
    let me = mine.call();
    let records = json!([
        { "state": "done", "app": "claude-code" },
        { "id": "a1", "state": "error", "app": "claude-code", "title": "the cart's tests" },
        { "id": "a2", "state": "done", "app": "claude-code" },
    ]);
    reporting(&desk, &me, &records);
    let events = shown(&desk);
    let lines: Vec<_> = (events.iter())
        .map(|event| (event.kind, event.detail.as_str()))
        .collect();
    assert_eq!(
        lines,
        [
            (Kind::Failed, "Claude Code · the cart's tests"),
            (Kind::Finished, "Claude Code · Done"),
        ],
        "a part that is done is the program's own business"
    );
    assert!(events[0].look.urgent && !events[1].look.urgent);
    Surface::text(&*desk.session(1).unwrap(), "y");
    assert!(shown(&desk).is_empty(), "seen, both go");
    desk.shutdown();
}

#[test]
fn a_program_that_waits_again_after_the_person_typed_is_a_new_line() {
    let (desk, scratch) = (desk(), Scratch::new());
    let mine = caller(&desk, scratch.path(), Some("me"));
    let me = mine.call();
    reporting(&desk, &me, &json!([{ "state": "blocked" }]));
    let first = shown(&desk);
    assert_eq!(first.len(), 1);
    // The person answers in the terminal; the program asks again.
    let session = desk.session(1).unwrap();
    Surface::text(&*session, "y\r");
    report(&desk, &json!([{ "state": "working" }]));
    report(&desk, &json!([{ "state": "blocked" }]));
    // The Event Center hears the program on a thread of its own, after its words show: it is
    // waited for itself.
    let again = soon(
        || shown(&desk),
        |again| again.len() == 1 && again[0].id != first[0].id,
    );
    assert_eq!(again.len(), 1, "{again:?}\n{}", session.text());
    assert_ne!(first[0].id, again[0].id, "{:?}", again[0].id);
    desk.shutdown();
}

#[test]
fn a_program_flipping_its_state_is_one_line_and_floods_neither_the_feed_nor_the_journal() {
    let (desk, scratch) = (desk(), Scratch::new());
    let mine = caller(&desk, scratch.path(), Some("me"));
    let me = mine.call();
    let (blocked, working) = (
        json!([{ "state": "blocked", "app": "codex" }]),
        json!([{ "state": "working", "app": "codex" }]),
    );
    reporting(&desk, &me, &working);
    for _ in 0..150 {
        report(&desk, &blocked);
        report(&desk, &working);
    }
    report(&desk, &blocked);
    let events = shown(&desk);
    assert_eq!(events.len(), 1, "{events:?}");
    let count = |sql: &str| -> u64 {
        desk.feed
            .store()
            .read(|db| {
                db.query_row(sql, [], |row| row.get(0))
                    .map_err(|why| why.to_string())
            })
            .unwrap()
    };
    let notices = count("SELECT COUNT(*) FROM change_events WHERE entity LIKE '%erminal%'");
    assert!(notices < 20, "{notices} notices of one terminal");
    let rows = count("SELECT COUNT(*) FROM center_events WHERE id LIKE 'status:%'");
    assert_eq!(rows, 1, "one row of the journal for the one record");
    desk.shutdown();
}

#[test]
fn what_is_done_is_not_said_twice_where_the_agent_waits_with_words_of_its_own() {
    let (desk, scratch) = (desk(), Scratch::new());
    let mine = caller(&desk, scratch.path(), None);
    let me = mine.call();
    reporting(
        &desk,
        &me,
        &json!([{ "state": "done", "app": "claude-code" }]),
    );
    assert_eq!(shown(&desk).len(), 1);
    let call = Call {
        from: Some("t1"),
        ..mine.call()
    };
    let asked = json!({"action": "interact", "ask": "Claude finished: the cart is fixed"});
    desk.window(&call, &asked).unwrap();
    let events = shown(&desk);
    let titles: Vec<&str> = events.iter().map(|event| event.title.as_str()).collect();
    assert_eq!(titles, ["Claude finished: the cart is fixed"]);
    desk.shutdown();
}

#[test]
fn a_command_that_ended_out_of_sight_is_one_line_with_its_code_and_time_until_the_person_types() {
    use crate::browser::Heard;
    use std::time::Duration;
    let (desk, scratch) = (desk(), Scratch::new());
    let mine = caller(&desk, scratch.path(), None);
    let open = json!({"action": "open", "kind": "terminal", "command": "printf ready; sleep 20", "wait_for": "ready"});
    desk.window(&mine.call(), &open).unwrap();
    let told = |code: Option<i32>, seconds: u64| {
        let took = Duration::from_secs(seconds);
        desk.heard("t1", Heard::Unattended { code, took });
        assert!(desk.writes_done(Duration::from_secs(5)));
        shown(&desk)
    };
    let events = told(Some(0), 252);
    assert_eq!(events.len(), 1, "{events:?}");
    let line = &events[0];
    assert_eq!(
        (line.kind, line.id.as_str(), line.tab.as_str()),
        (Kind::Command, "command:t1:1", "t1")
    );
    // Titled by its terminal, as every terminal's line is; it wants the person.
    assert!(line.title.starts_with("printf "), "{}", line.title);
    assert_eq!(line.detail, "Finished in 4m 12s");
    assert!(line.look.urgent);
    assert_eq!(line.labels(), ["Show", "Dismiss"]);
    // A newer one takes its place: one line a terminal.
    let events = told(Some(2), 45);
    assert_eq!(events.len(), 1);
    assert_eq!(
        (events[0].id.as_str(), events[0].detail.as_str()),
        ("command:t1:2", "Failed with 2 after 45s")
    );
    assert_eq!(told(None, 3_700)[0].detail, "Ended after 1h 1m");
    // The person types in that terminal: seen, it goes.
    Surface::text(&*desk.session(1).unwrap(), "x");
    assert!(shown(&desk).is_empty());
    desk.shutdown();
}

#[test]
fn a_bell_out_of_sight_is_one_line_that_wants_the_person_until_they_type() {
    use crate::browser::Heard;
    use std::time::Duration;
    let (desk, scratch) = (desk(), Scratch::new());
    let mine = caller(&desk, scratch.path(), None);
    let open = json!({"action": "open", "kind": "terminal", "command": "printf ready; sleep 20", "wait_for": "ready"});
    desk.window(&mine.call(), &open).unwrap();
    let rang = || {
        desk.heard("t1", Heard::Rang);
        assert!(desk.writes_done(Duration::from_secs(5)));
        shown(&desk)
    };
    let events = rang();
    assert_eq!(events.len(), 1, "{events:?}");
    let line = &events[0];
    assert_eq!(
        (line.kind, line.id.as_str(), line.tab.as_str()),
        (Kind::Said, "bell:t1:1", "t1")
    );
    assert_eq!(line.detail, "Rang the bell");
    assert!(line.look.urgent, "it gives the tab its dot");
    // Rung again before the person looked: still the one line.
    let events = rang();
    assert_eq!(events.len(), 1);
    assert_eq!(events[0].id, "bell:t1:1");
    Surface::text(&*desk.session(1).unwrap(), "x");
    assert!(shown(&desk).is_empty());
    desk.shutdown();
}
