//! Tests of `permits`: a permission is held until the person answers it, and let go of,
//! undecided, when the program in its terminal no longer waits, its terminal goes, or the
//! connection that asked drops; several wait in one terminal side by side.

use std::sync::mpsc::{Receiver, RecvTimeoutError};
use std::time::Duration;

use serde_json::json;

use super::{Choice, Permission, Permits, words};

fn asked(pane: &str, by: u64) -> Permission {
    Permission {
        pane: pane.to_string(),
        tool: "Bash".into(),
        input: json!({"command": "npm test", "description": "Run the tests"}),
        always: true,
        by,
        from: None,
    }
}

/// What the one who asked hears: the person's choice, or `None` once it was let go of.
fn heard(answer: &Receiver<Choice>) -> Option<Choice> {
    match answer.recv_timeout(Duration::from_secs(1)) {
        Ok(choice) => Some(choice),
        Err(RecvTimeoutError::Disconnected) => None,
        Err(RecvTimeoutError::Timeout) => panic!("still held"),
    }
}

fn held(answer: &Receiver<Choice>) -> bool {
    matches!(
        answer.recv_timeout(Duration::from_millis(20)),
        Err(RecvTimeoutError::Timeout)
    )
}

#[test]
fn the_persons_answer_reaches_the_one_who_asked_and_the_permission_goes() {
    let permits = Permits::default();
    let (n, answer) = permits.ask(&asked("t3", 1));
    let waiting = permits.waiting();
    assert_eq!(waiting.len(), 1);
    assert_eq!((waiting[0].n, waiting[0].pane.as_str()), (n, "t3"));
    assert!(waiting[0].always);
    assert!(permits.answer(n, Choice::Always));
    assert_eq!(heard(&answer), Some(Choice::Always));
    assert!(permits.waiting().is_empty());
    assert!(!permits.answer(n, Choice::Allow), "answered once");
}

#[test]
fn it_is_let_go_of_once_the_program_that_waited_goes_on() {
    let permits = Permits::default();
    let (_, answer) = permits.ask(&asked("t3", 1));
    // Not seen waiting yet (the hook came before the report): nothing to go on from.
    assert!(permits.status("t3", false).is_empty());
    assert!(held(&answer));
    assert!(permits.status("t3", true).is_empty());
    assert!(permits.status("t4", false).is_empty(), "another terminal's");
    assert!(held(&answer));
    assert_eq!(permits.status("t3", false), ["t3"]);
    assert_eq!(heard(&answer), None, "undecided, never no");
    assert!(permits.waiting().is_empty());
}

#[test]
fn its_terminal_gone_lets_go_of_its_permissions_alone() {
    let permits = Permits::default();
    let (_, three) = permits.ask(&asked("t3", 1));
    let (_, four) = permits.ask(&asked("t4", 2));
    assert_eq!(permits.pane_gone("t3"), ["t3"]);
    assert_eq!(heard(&three), None);
    assert!(held(&four));
    assert_eq!(permits.waiting().len(), 1);
}

#[test]
fn two_asked_in_one_terminal_wait_side_by_side_and_are_answered_apart() {
    let permits = Permits::default();
    let (first, one) = permits.ask(&asked("t3", 1));
    let (second, two) = permits.ask(&asked("t3", 2));
    assert_ne!(first, second);
    assert_eq!(permits.waiting().len(), 2);
    assert!(permits.answer(second, Choice::Deny));
    assert_eq!(heard(&two), Some(Choice::Deny));
    assert!(held(&one));
    assert!(permits.answer(first, Choice::Allow));
    assert_eq!(heard(&one), Some(Choice::Allow));
}

#[test]
fn the_program_going_on_after_an_answer_keeps_the_one_beside_it_until_it_waits_again() {
    let permits = Permits::default();
    let (first, one) = permits.ask(&asked("t3", 1));
    let (_, two) = permits.ask(&asked("t3", 2));
    permits.status("t3", true);
    assert!(permits.answer(first, Choice::Allow));
    assert_eq!(heard(&one), Some(Choice::Allow));
    // The program goes on from the answer: that says nothing of the other question yet.
    assert!(permits.status("t3", false).is_empty());
    assert!(held(&two));
    // It waits again, for the second, and goes on from that: the second is past.
    assert!(permits.status("t3", true).is_empty());
    assert_eq!(permits.status("t3", false), ["t3"]);
    assert_eq!(heard(&two), None);
}

#[test]
fn a_connection_that_drops_lets_go_of_what_it_asked() {
    let permits = Permits::default();
    let (_, mine) = permits.ask(&asked("t3", 7));
    let (_, theirs) = permits.ask(&asked("t3", 8));
    assert_eq!(permits.connection_gone(7), ["t3"]);
    assert_eq!(heard(&mine), None);
    assert!(held(&theirs));
}

#[test]
fn a_terminal_answered_from_the_center_is_covered_until_its_program_goes_on() {
    let permits = Permits::default();
    let (n, _answer) = permits.ask(&asked("t3", 1));
    assert!(permits.covered().contains("t3"));
    permits.status("t3", true);
    permits.answer(n, Choice::Allow);
    // Answered, and the program has not said it went on yet: its own waiting line stays out.
    assert!(permits.covered().contains("t3"));
    permits.status("t3", false);
    assert!(!permits.covered().contains("t3"));
}

#[test]
fn what_the_person_reads_is_the_tool_and_what_it_runs_plain_and_short() {
    let input = json!({"command": "npm test", "description": "Run the tests"});
    assert_eq!(
        words("Bash", &input),
        "approve Bash: Run the tests · npm test"
    );
    assert_eq!(
        words("Bash", &json!({"command": "rm -rf build"})),
        "approve Bash: rm -rf build"
    );
    assert_eq!(
        words(
            "Edit",
            &json!({"file_path": "/src/a.rs", "old_string": "x"})
        ),
        "approve Edit: /src/a.rs"
    );
    assert_eq!(words("mcp__x__y", &json!({})), "approve mcp__x__y");
    // A line that turns around or hides, or would act on a terminal, is plain words.
    let sly = json!({"command": "echo\u{202e}txt.exe\n\u{1b}[2Jgone\u{200b}"});
    assert_eq!(words("Bash", &sly), "approve Bash: echotxt.exe [2Jgone");
    let long = words("Bash", &json!({"command": "x".repeat(500)}));
    assert_eq!(long.chars().count(), 200);
    assert!(long.ends_with('…'));
}
