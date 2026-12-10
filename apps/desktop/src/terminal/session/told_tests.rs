//! Tests of `told`: what a session tells of the commands its shell ended and of its program's
//! notes, and what waits for the person until they type.

use std::sync::{Arc, Mutex};

use serde_json::json;

use super::super::tests::{open, tell, until};
use super::super::{DEFAULT_WAIT, Since, Until};
use crate::surface::Surface;

#[test]
fn each_command_the_shell_ends_is_told_once_with_whether_the_persons_keys_typed_it() {
    let (_daemon, session) = open("");
    assert!(session.wait_prompt(DEFAULT_WAIT));
    let heard = Arc::new(Mutex::new(vec![]));
    let told = Arc::clone(&heard);
    session.on_command(move |ended, theirs| told.lock().unwrap().push((ended.code, theirs)));
    Surface::text(&session, "exit-3-not\r");
    Surface::text(&session, "\u{3}");
    session.type_in("false\n", &[]).unwrap();
    assert!(matches!(
        session.wait(None, Since::Now, DEFAULT_WAIT),
        Until::Finished(_) | Until::Settled
    ));
    until(|| heard.lock().unwrap().len() == 2);
    // The person's line ran a program the stand-in does not know until Control-C stopped it.
    assert_eq!(
        *heard.lock().unwrap(),
        [(Some(130), true), (Some(1), false)]
    );
}

#[test]
fn a_note_waits_for_the_person_as_one_plain_line_until_they_type() {
    let (daemon, session) = open("");
    let notes = Arc::new(Mutex::new(0));
    let heard = Arc::clone(&notes);
    session.on_note(move || *heard.lock().unwrap() += 1);
    let body = format!("done\u{1b}[31m {}", "x".repeat(300));
    tell(
        &daemon,
        &session,
        "notice",
        json!({ "title": "Build", "body": body }),
    );
    until(|| session.note().is_some());
    let (number, note) = session.note().unwrap();
    assert_eq!(number, 1);
    assert!(note.starts_with("Build: done"), "{note}");
    assert!(
        note.chars().count() <= 200 && !note.contains('\u{1b}'),
        "{note}"
    );
    assert_eq!(*notes.lock().unwrap(), 1);
    Surface::text(&session, "l");
    assert_eq!(session.note(), None);
}

#[test]
fn a_bell_rung_unseen_keeps_its_first_number_until_the_person_types() {
    let (_daemon, session) = open("");
    assert!(session.wait_prompt(DEFAULT_WAIT));
    session.rang_unseen();
    let first = session.unseen_bell();
    session.rang_unseen();
    assert!(first.is_some());
    assert_eq!(session.unseen_bell(), first);
    Surface::text(&session, "l");
    assert_eq!(session.unseen_bell(), None);
}
