//! Tests of `term`: a terminal opens while the app has room for it; over the bound it is refused,
//! and no terminal whose program runs is ended to make room.

use serde_json::json;

use super::super::tests::{caller, desk};
use crate::browser::Heard;
use crate::testing::Scratch;

#[test]
fn a_terminal_over_the_bound_is_refused_and_no_running_program_is_ended_for_it() {
    let (desk, scratch) = (desk(), Scratch::new());
    desk.room.hold(2);
    let mine = caller(&desk, scratch.path(), None);
    let open =
        json!({"action": "open", "kind": "terminal", "command": "sleep 30", "yield_ms": 200});
    desk.window(&mine.call(), &open).unwrap();
    desk.window(&mine.call(), &open).unwrap();
    // The person closes t1's tab: its program runs on, out of sight.
    desk.heard("t1", Heard::Closed("closed"));
    // An `open` says what it did not open in its answer, as it does of any tab.
    let refused = desk.window(&mine.call(), &open).unwrap();
    assert!(
        refused.starts_with("not opened: 2 terminals are open") && refused.contains("`close`"),
        "{refused}"
    );
    let sessions: Vec<_> = crate::lock(&desk.sessions).values().cloned().collect();
    assert_eq!(sessions.len(), 2, "nothing was taken for the new one");
    assert!(
        sessions.iter().all(|session| !session.ended()),
        "no program was ended to make room"
    );
    // Room made by its owner's close: the next one opens, and the refusal is no longer news.
    desk.window(&mine.call(), &json!({"action": "close", "tab": "t2"}))
        .unwrap();
    desk.window(&mine.call(), &open).unwrap();
    assert!(desk.room.refused().is_empty());
    desk.shutdown();
}

#[test]
fn a_terminal_whose_program_ended_makes_room_for_the_next_one() {
    let (desk, scratch) = (desk(), Scratch::new());
    desk.room.hold(3);
    let mine = caller(&desk, scratch.path(), None);
    let call = crate::desk::Call {
        person: true,
        ..mine.call()
    };
    let group = crate::projects::key(mine.project.id);
    for _ in 0..3 {
        desk.person_terminal(&call, &group, "sh -c 'exit 0'")
            .unwrap();
    }
    // Each program ends; waiting for text that never shows returns when it does.
    let sessions: Vec<_> = crate::lock(&desk.sessions).values().cloned().collect();
    for session in sessions {
        let until = session.wait(Some("never shown"), 0, std::time::Duration::from_secs(10));
        assert_eq!(until, crate::terminal::Until::Exited);
    }
    desk.person_terminal(&call, &group, "sh -c 'exit 0'")
        .unwrap();
    assert_eq!(crate::lock(&desk.sessions).len(), 3);
    assert!(desk.room.refused().is_empty());
    desk.shutdown();
}

#[test]
fn another_projects_terminals_are_never_ended_for_this_ones() {
    let (desk, mine, theirs) = (desk(), Scratch::new(), Scratch::new());
    desk.room.hold(1);
    let (me, them) = (
        caller(&desk, mine.path(), None),
        caller(&desk, theirs.path(), None),
    );
    let ends = json!({"action": "open", "kind": "terminal", "command": "sh -c 'exit 0'"});
    let call = crate::desk::Call {
        person: true,
        ..them.call()
    };
    let group = crate::projects::key(them.project.id);
    desk.person_terminal(&call, &group, "sh -c 'exit 0'")
        .unwrap();
    let session = crate::lock(&desk.sessions)
        .values()
        .next()
        .cloned()
        .unwrap();
    let until = session.wait(Some("never shown"), 0, std::time::Duration::from_secs(10));
    assert_eq!(until, crate::terminal::Until::Exited);
    let refused = desk.window(&me.call(), &ends).unwrap();
    assert!(
        refused.starts_with("not opened: 1 terminal is open"),
        "{refused}"
    );
    assert_eq!(crate::lock(&desk.sessions).len(), 1);
    desk.shutdown();
}

#[test]
fn reading_a_terminal_with_nothing_to_type_or_wait_for_answers_at_once() {
    let (desk, scratch) = (desk(), Scratch::new());
    let mine = caller(&desk, scratch.path(), None);
    let open = json!({"action": "open", "kind": "terminal",
        "command": "sh -c 'echo ready; sleep 30'", "wait_for": "ready"});
    desk.window(&mine.call(), &open).unwrap();
    let began = std::time::Instant::now();
    let read = desk
        .window(&mine.call(), &json!({"action": "interact", "tab": "t1"}))
        .unwrap();
    assert!(read.contains("ready"), "{read}");
    assert!(
        began.elapsed() < std::time::Duration::from_millis(300),
        "a read waited {:?}",
        began.elapsed()
    );
    desk.shutdown();
}

/// How an agent drives a terminal through the window's tool, each step timed and its answer
/// measured: an interactive interpreter, a shell's question, a long command stopped with Ctrl-C,
/// a full-screen program. Run by hand (`--ignored --nocapture`); it asserts what each step must
/// get back, and prints how long it took and how many bytes the answer cost.
#[test]
#[ignore = "a measurement, run by hand"]
fn an_agent_drives_interactive_programs_quickly_and_cheaply() {
    let (desk, scratch) = (desk(), Scratch::new());
    let mine = caller(&desk, scratch.path(), Some("me"));
    let me = mine.call();
    let step = |name: &str, args: serde_json::Value, wanted: &str| {
        let began = std::time::Instant::now();
        let said = desk.window(&me, &args).unwrap();
        let took = began.elapsed();
        println!(
            "{name:<28} {:>6} ms {:>6} bytes",
            took.as_millis(),
            said.len()
        );
        if took.as_millis() > 2000 {
            println!("SLOW {name}:\n{said}\n---");
        }
        assert!(said.contains(wanted), "{name}: no {wanted:?} in:\n{said}");
        said
    };
    step(
        "open the shell",
        json!({"action": "open", "kind": "terminal"}),
        "t1 (terminal)",
    );
    step(
        "start python",
        json!({"action": "interact", "tab": "t1", "input": "python3 -q\n", "wait_for": ">>>"}),
        ">>>",
    );
    step(
        "python: 6*7",
        json!({"action": "interact", "tab": "t1", "input": "6*7\n", "wait_for": "42"}),
        "42",
    );
    step(
        "python: a block",
        json!({"action": "interact", "tab": "t1",
            "input": "for i in range(3):\n    print('row', i)\n\n", "wait_for": "row 2"}),
        "row 2",
    );
    step(
        "leave python",
        json!({"action": "interact", "tab": "t1", "keys": ["Ctrl-D"]}),
        "",
    );
    step(
        "the shell asks",
        json!({"action": "interact", "tab": "t1",
            "input": "printf 'Name? '; read n; echo hello-$n\n", "wait_for": "Name? "}),
        "Name?",
    );
    step(
        "answer it",
        json!({"action": "interact", "tab": "t1", "input": "ada\n", "wait_for": "hello-ada"}),
        "hello-ada",
    );
    step(
        "a long command",
        json!({"action": "interact", "tab": "t1", "input": "sleep 30\n", "yield_ms": 300}),
        "",
    );
    let stopped = step(
        "Ctrl-C stops it",
        json!({"action": "interact", "tab": "t1", "keys": ["Ctrl-C"], "yield_ms": 500}),
        "",
    );
    assert!(!stopped.contains("has run for"), "{stopped}");
    step(
        "a full-screen program",
        json!({"action": "interact", "tab": "t1",
            "input": "seq 1 500 | less\n", "wait_for": "1"}),
        "1",
    );
    step(
        "page down in it",
        json!({"action": "interact", "tab": "t1", "keys": ["Space"], "yield_ms": 300}),
        "",
    );
    step(
        "quit it",
        json!({"action": "interact", "tab": "t1", "input": "q", "yield_ms": 300}),
        "",
    );
    step(
        "read the screen",
        json!({"action": "interact", "tab": "t1"}),
        "screen",
    );
    desk.shutdown();
}
