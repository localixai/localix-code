//! Tests of `permits`: a permission a coding agent's hook holds in a terminal is that terminal's
//! line in the Event Center, with Allow, Always and Deny, and the person's click is the hook's
//! answer; what goes on in the terminal instead lets it go, undecided.

use std::sync::mpsc::{Receiver, RecvTimeoutError};
use std::time::Duration;

use serde_json::json;

use super::super::Kind;
use super::super::tests::shown;
use crate::desk::permits::{Choice, Permission};
use crate::desk::tests::{caller, desk};
use crate::surface::Surface;
use crate::testing::Scratch;

/// A terminal whose program waits for the person's approval (OSC 7501), says `ready`, then goes
/// on once a line is typed.
fn waiting_terminal() -> serde_json::Value {
    let command = r"printf '\033]7501;state=blocked:app=claude-code:kind=permission\007ready'; read x; printf '\033]7501;state=working:app=claude-code\007went'; sleep 20";
    json!({"action": "open", "kind": "terminal", "command": command, "wait_for": "ready"})
}

/// Claude Code's hook in terminal `pane` asks to run the tests: from the terminal's own program,
/// as a hook started in it is known by its lineage.
fn bash(desk: &crate::desk::Desk, pane: &str, always: bool) -> Permission {
    let id = pane.strip_prefix('t').and_then(|id| id.parse().ok());
    let from = id.and_then(|id| desk.session(id).ok());
    Permission {
        pane: pane.to_string(),
        tool: "Bash".into(),
        input: json!({"command": "npm test", "description": "Run the tests"}),
        always,
        by: 1,
        from: from.and_then(|session| libc::pid_t::try_from(session.pid()).ok()),
    }
}

fn heard(answer: &Receiver<Choice>) -> Result<Choice, RecvTimeoutError> {
    answer.recv_timeout(Duration::from_secs(10))
}

#[test]
fn a_permission_held_in_a_terminal_is_its_line_and_the_persons_allow_is_the_answer() {
    let (desk, scratch) = (desk(), Scratch::new());
    let me = caller(&desk, scratch.path(), Some("me"));
    desk.window(&me.call(), &waiting_terminal()).unwrap();
    assert_eq!(
        shown(&desk)[0].kind,
        Kind::Waiting,
        "the program's own line"
    );
    let answer = desk.ask_permission(&bash(&desk, "t1", true)).unwrap();
    let events = shown(&desk);
    assert_eq!(events.len(), 1, "one line on the terminal: {events:?}");
    let line = &events[0];
    assert_eq!((line.kind, line.tab.as_str()), (Kind::Ask, "t1"));
    assert!(line.title.starts_with("printf "), "{}", line.title);
    assert_eq!(line.detail, "approve Bash: Run the tests · npm test");
    assert_eq!(line.words, line.detail, "its tab waits with it");
    assert_eq!(
        line.labels(),
        ["Allow", "Always", "Deny", "Show", "Dismiss"]
    );
    desk.center_do(line.n, 0);
    assert_eq!(heard(&answer), Ok(Choice::Allow));
    // Answered: neither it nor the program's waiting line stays, before the program goes on.
    assert!(shown(&desk).is_empty(), "{:?}", shown(&desk));
    desk.shutdown();
}

#[test]
fn always_is_offered_only_with_a_rule_and_deny_is_the_persons_no() {
    let (desk, scratch) = (desk(), Scratch::new());
    let me = caller(&desk, scratch.path(), Some("me"));
    desk.window(&me.call(), &waiting_terminal()).unwrap();
    let answer = desk.ask_permission(&bash(&desk, "t1", false)).unwrap();
    let events = shown(&desk);
    assert_eq!(events[0].labels(), ["Allow", "Deny", "Show", "Dismiss"]);
    desk.center_do(events[0].n, 1);
    assert_eq!(heard(&answer), Ok(Choice::Deny));
    desk.shutdown();
}

#[test]
fn answered_in_the_terminal_it_is_let_go_of_undecided() {
    let (desk, scratch) = (desk(), Scratch::new());
    let me = caller(&desk, scratch.path(), Some("me"));
    desk.window(&me.call(), &waiting_terminal()).unwrap();
    let answer = desk.ask_permission(&bash(&desk, "t1", true)).unwrap();
    Surface::text(&*desk.session(1).unwrap(), "y\r");
    assert_eq!(heard(&answer), Err(RecvTimeoutError::Disconnected));
    desk.shutdown();
}

#[test]
fn its_terminal_closed_lets_it_go_and_no_terminal_holds_none() {
    let (desk, scratch) = (desk(), Scratch::new());
    let me = caller(&desk, scratch.path(), Some("me"));
    assert!(
        desk.ask_permission(&bash(&desk, "t1", true)).is_none(),
        "no terminal"
    );
    desk.window(&me.call(), &waiting_terminal()).unwrap();
    assert!(
        desk.ask_permission(&bash(&desk, "w1", true)).is_none(),
        "no terminal"
    );
    let answer = desk.ask_permission(&bash(&desk, "t1", true)).unwrap();
    desk.window(&me.call(), &json!({"action": "close", "tab": "t1"}))
        .unwrap();
    assert_eq!(heard(&answer), Err(RecvTimeoutError::Disconnected));
    desk.shutdown();
}

#[test]
fn a_process_asks_only_in_the_terminal_it_runs_in() {
    let (desk, scratch) = (desk(), Scratch::new());
    let me = caller(&desk, scratch.path(), Some("me"));
    desk.window(&me.call(), &waiting_terminal()).unwrap();
    desk.window(&me.call(), &waiting_terminal()).unwrap();
    // The program of t2 names t1: no question is held in a terminal it does not run in.
    let theirs = Permission {
        pane: "t1".into(),
        ..bash(&desk, "t2", true)
    };
    assert!(desk.ask_permission(&theirs).is_none(), "another terminal's");
    // Nor from a process outside every terminal, or one the connection could not name.
    let outside = Permission {
        from: libc::pid_t::try_from(std::process::id()).ok(),
        ..bash(&desk, "t1", true)
    };
    assert!(desk.ask_permission(&outside).is_none(), "no terminal's");
    let unknown = Permission {
        from: None,
        ..bash(&desk, "t1", true)
    };
    assert!(desk.ask_permission(&unknown).is_none(), "nobody's");
    assert!(desk.ask_permission(&bash(&desk, "t1", true)).is_some());
    desk.shutdown();
}

#[test]
fn a_dropped_connection_takes_its_line_away() {
    let (desk, scratch) = (desk(), Scratch::new());
    let me = caller(&desk, scratch.path(), Some("me"));
    desk.window(&me.call(), &waiting_terminal()).unwrap();
    let answer = desk.ask_permission(&bash(&desk, "t1", true)).unwrap();
    assert_eq!(shown(&desk)[0].kind, Kind::Ask);
    desk.connection_gone(1);
    assert_eq!(heard(&answer), Err(RecvTimeoutError::Disconnected));
    let events = shown(&desk);
    assert_eq!(events.len(), 1);
    assert_eq!(
        events[0].kind,
        Kind::Waiting,
        "the program's own line again"
    );
    desk.shutdown();
}
