//! A session as its view sees it, over a terminal of the stand-in for localixd: the first frame
//! is full and holds what the program wrote, the view is told as the output changes, keys and
//! text reach the program, the frame says how the program ended, and the history clears.

use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, Instant};

use super::super::tests::open;
use crate::surface::{Frame, Key, KeyCode, Surface};
use crate::terminal::{DEFAULT_WAIT, Session, Since, Until};

/// Waits until `seen` holds of the frames drawn, a few seconds at most.
fn frame_until(session: &Session, seen: impl Fn(&Frame) -> bool) -> Frame {
    let started = Instant::now();
    let mut frame = Frame::default();
    while started.elapsed() < Duration::from_secs(5) {
        if session.frame(&mut frame, true) && seen(&frame) {
            return frame;
        }
        crate::backoff(Duration::from_millis(20));
    }
    let rows: Vec<String> = frame.rows.iter().map(|row| row.text.clone()).collect();
    panic!("never drawn: {rows:?}");
}

fn shows(frame: &Frame, text: &str) -> bool {
    frame.rows.iter().any(|row| row.text.contains(text))
}

#[test]
fn the_first_frame_is_full_and_shows_the_output() {
    let (_daemon, session) = open("printf 'hello from the program'; sleep 20");
    let frame = frame_until(&session, |frame| shows(frame, "hello from the program"));
    assert!(frame.full);
    let size = (crate::terminal::COLUMNS, crate::terminal::ROWS);
    assert_eq!((frame.columns, frame.lines), size);
}

#[test]
fn text_and_keys_reach_the_program_and_the_view_is_told_of_its_answer() {
    let (_daemon, session) = open("");
    assert!(session.wait_prompt(DEFAULT_WAIT));
    let told = Arc::new(AtomicUsize::new(0));
    let counted = Arc::clone(&told);
    session.on_changed(move || {
        counted.fetch_add(1, Ordering::SeqCst);
    });
    Surface::text(&session, "echo typed-here");
    let enter = Key {
        code: KeyCode::Enter,
        text: "\r".into(),
        ..Key::default()
    };
    assert!(session.key(&enter));
    frame_until(&session, |frame| {
        (frame.rows.iter()).any(|row| row.text == "typed-here")
    });
    assert!(told.load(Ordering::SeqCst) >= 1);
    // Out of sight it keeps no render state: the next frame is a full one.
    session.hidden();
    let mut frame = Frame::default();
    assert!(session.frame(&mut frame, false));
    assert!(frame.full && shows(&frame, "typed-here"));
}

#[test]
fn the_frame_says_how_the_program_ended_once_it_has() {
    let (_daemon, session) = open("printf 'last words'; sleep 0.1; exit 3");
    assert_eq!(session.wait(None, Since::Now, DEFAULT_WAIT), Until::Exited);
    let frame = frame_until(&session, |frame| frame.ended.is_some());
    assert_eq!(frame.ended.as_deref(), Some("(the program exited with 3)"));
    assert!(shows(&frame, "last words"));
}

#[test]
fn clearing_empties_the_history_the_daemon_keeps() {
    let (_daemon, session) = open("seq 1 60; sleep 30");
    assert_eq!(
        session.wait(Some("60"), Since::Opened, DEFAULT_WAIT),
        Until::Matched
    );
    assert!(
        session.last_lines(100).contains("\n1\n") || session.last_lines(100).starts_with("1\n")
    );
    session.clear();
    let deadline = Instant::now() + DEFAULT_WAIT;
    while session.last_lines(100).starts_with("1\n") && Instant::now() < deadline {
        crate::backoff(Duration::from_millis(20));
    }
    assert!(
        !session.last_lines(100).starts_with("1\n"),
        "{}",
        session.last_lines(100)
    );
}
