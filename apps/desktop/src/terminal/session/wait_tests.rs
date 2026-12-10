//! Tests of the waits: what an agent waits for after it typed, as the daemon weighs it and the
//! session reads its answer, and the shell's own steps, waited for as the daemon tells them.

use std::time::{Duration, Instant};

use super::super::tests::open;
use super::super::{DEFAULT_WAIT, Since, Until};

#[test]
fn a_text_that_shows_once_more_ends_the_wait_and_one_already_shown_does_not() {
    let (_daemon, session) = open("printf 'ready> '; while read x; do echo got-$x; done");
    assert_eq!(
        session.wait(Some("ready>"), Since::Opened, DEFAULT_WAIT),
        Until::Matched
    );
    // Shown already, it is met only when it shows once more.
    let short = Duration::from_millis(300);
    assert_eq!(
        session.wait(Some("ready>"), Since::Now, short),
        Until::Deadline
    );
    session.type_in("a\n", &[]).unwrap();
    // The answer came before the wait began: counted from the input, it is still met.
    assert_eq!(
        session.wait(Some("got-a"), Since::Typed, DEFAULT_WAIT),
        Until::Matched
    );
}

#[test]
fn a_command_the_shell_says_ended_ends_the_wait_with_its_code() {
    let (_daemon, session) = open("");
    assert!(session.wait_prompt(DEFAULT_WAIT));
    session.type_in("sleep 0.2; false\n", &[]).unwrap();
    let Until::Finished(ended) = session.wait(None, Since::Typed, DEFAULT_WAIT) else {
        panic!(
            "the command's end was not waited for: {}",
            session.snapshot()
        );
    };
    assert!(ended.took >= Duration::from_millis(150), "{ended:?}");
}

#[test]
fn a_command_still_at_work_when_the_time_is_out_is_said_to_be() {
    let (_daemon, session) = open("");
    assert!(session.wait_prompt(DEFAULT_WAIT));
    session.type_in("sleep 30\n", &[]).unwrap();
    let started = Instant::now();
    assert_eq!(
        session.wait(None, Since::Typed, Duration::from_millis(500)),
        Until::Running
    );
    assert!(started.elapsed() < Duration::from_secs(3));
}

#[test]
fn output_that_stopped_has_settled_and_a_program_that_ends_ends_the_wait() {
    let (_daemon, session) = open("printf 'up'; sleep 30");
    assert_eq!(session.wait(None, Since::Now, DEFAULT_WAIT), Until::Settled);
    let (_daemon, session) = open("sleep 0.2; exit 4");
    assert_eq!(
        session.wait(Some("never"), Since::Now, DEFAULT_WAIT),
        Until::Exited
    );
    assert_eq!(session.status(), Some(4));
}

#[test]
fn the_shells_prompts_and_command_ends_are_waited_for_as_it_tells_them() {
    let (_daemon, session) = open("");
    assert!(session.wait_prompt(DEFAULT_WAIT));
    let (prompts, ended) = (session.prompts(), session.commands_ended());
    session.type_in("false\n", &[]).unwrap();
    let end = session.wait_command_end(ended, DEFAULT_WAIT).unwrap();
    assert_eq!(end.code, Some(1));
    assert!(session.wait_prompt_after(prompts, DEFAULT_WAIT));
    // Nothing more comes: the wait runs out.
    assert!(
        session
            .wait_command_end(ended + 1, Duration::from_millis(100))
            .is_none()
    );
}

#[test]
fn how_a_wait_ended_is_said_in_words_with_what_it_missed() {
    let most = Duration::from_secs(2);
    assert_eq!(Until::Matched.said(Some("ok"), most), "\"ok\" showed.");
    assert!(Until::Deadline.missed(Some("ok")));
    assert!(!Until::Settled.missed(None));
    assert!(
        Until::Running.said(None, most).contains("still"),
        "{}",
        Until::Running.said(None, most)
    );
}
