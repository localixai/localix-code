//! Tests of a session over a terminal of a stand-in for localixd (`daemon/stand_in`): it opens
//! there, shows what the program prints, hears what the daemon tells, ends and closes.

use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;

use serde_json::json;

use super::{Session, Since, Until};
use crate::testing::{Terminals, terminals};

/// How `command` opens in `/tmp`, `before` restored first, with the daemon's environment.
fn opening<'a>(command: &'a str, before: &'a str) -> super::Opening<'a> {
    super::Opening {
        command,
        dir: Path::new("/tmp"),
        before,
        env: None,
    }
}

/// A terminal of a stand-in of its own, running `command` (empty: the person's shell).
pub(super) fn open(command: &str) -> (Terminals, Session) {
    let daemon = terminals(8);
    let session = Session::open(&daemon.client, &opening(command, "")).unwrap();
    (daemon, session)
}

/// The stand-in tells terminal `session` `method` with `params`, as the daemon would; back once
/// the session heard it.
pub(super) fn tell(daemon: &Terminals, session: &Session, method: &str, params: serde_json::Value) {
    daemon.tell(session, method, params);
}

const SOON: Duration = Duration::from_secs(5);

#[test]
fn what_the_program_prints_shows_on_the_screen() {
    let (_daemon, session) = open("printf 'up'; exec sleep 30");
    assert_eq!(
        session.wait(Some("up"), Since::Opened, SOON),
        Until::Matched
    );
    assert!(session.text().starts_with("up"), "{}", session.text());
    assert!(!session.ended());
}

#[test]
fn the_variables_given_are_the_programs_environment() {
    let daemon = terminals(8);
    let env = [("GREETING".to_owned(), "hello".to_owned())];
    let opening = super::Opening {
        env: Some(&env),
        ..opening("echo $GREETING; sleep 30", "")
    };
    let session = Session::open(&daemon.client, &opening).unwrap();
    assert_eq!(
        session.wait(Some("hello"), Since::Opened, SOON),
        Until::Matched
    );
}

#[test]
fn a_program_that_ends_says_how_and_its_end_is_heard() {
    let (_daemon, session) = open("sleep 0.1; exit 3");
    let ended = Arc::new(AtomicU32::new(0));
    let heard = Arc::clone(&ended);
    session.on_end(move || {
        heard.fetch_add(1, Ordering::SeqCst);
    });
    assert_eq!(session.wait(None, Since::Now, SOON), Until::Exited);
    assert_eq!(session.status(), Some(3));
    assert_eq!(ended.load(Ordering::SeqCst), 1);
    assert!(
        session.snapshot().contains("exited with 3"),
        "{}",
        session.snapshot()
    );
}

#[test]
fn a_terminal_the_daemon_has_no_room_for_is_refused_as_such() {
    let daemon = terminals(1);
    let first = Session::open(&daemon.client, &opening("sleep 30", "")).unwrap();
    let Err(refused) = Session::open(&daemon.client, &opening("sleep 30", "")) else {
        panic!("a second terminal past the daemon's room opened");
    };
    assert!(refused.no_room(), "{refused}");
    // Closed, it gives its place back.
    first.close();
    assert!(first.ended());
    Session::open(&daemon.client, &opening("sleep 30", "")).unwrap();
}

#[test]
fn closing_tells_the_daemon_once_and_lets_go_of_the_tab() {
    let daemon = terminals(4);
    let session = Session::open(&daemon.client, &opening("sleep 30", "")).unwrap();
    struct Tab(Arc<AtomicU32>);
    impl Drop for Tab {
        fn drop(&mut self) {
            self.0.fetch_add(1, Ordering::SeqCst);
        }
    }
    let dropped = Arc::new(AtomicU32::new(0));
    session.keep_view(Box::new(Tab(Arc::clone(&dropped))));
    session.close();
    session.close();
    drop(session);
    assert_eq!(dropped.load(Ordering::SeqCst), 1);
    // Its place is the daemon's again: one more opens where four were held.
    for _ in 0..4 {
        Session::open(&daemon.client, &opening("sleep 30", "")).unwrap();
    }
}

#[test]
fn a_restored_screen_shows_before_the_programs_output() {
    let daemon = terminals(4);
    let opened = Session::open(&daemon.client, &opening("printf now; sleep 30", "before"));
    let session = opened.unwrap();
    assert_eq!(
        session.wait(Some("now"), Since::Opened, SOON),
        Until::Matched
    );
    assert_eq!(
        session.text().lines().take(2).collect::<Vec<_>>(),
        ["before", "now"]
    );
}

#[test]
fn what_is_typed_reaches_the_program_and_a_key_with_no_name_is_refused_first() {
    let (_daemon, session) = open(r#"sh -c 'printf "name? "; read n; echo hello $n; sleep 30'"#);
    assert_eq!(
        session.wait(Some("name?"), Since::Opened, SOON),
        Until::Matched
    );
    let refused = session.type_in("bob", &["Nope".into()]);
    assert!(refused.unwrap_err().contains("no key called `Nope`"));
    assert!(!session.text().contains("bob"));
    session.type_in("bob\n", &[]).unwrap();
    assert_eq!(
        session.wait(Some("hello bob"), Since::Typed, SOON),
        Until::Matched
    );
}

#[test]
fn the_shell_at_its_prompt_is_in_front_and_a_command_it_runs_takes_its_place() {
    let (_daemon, session) = open("");
    assert!(session.wait_prompt(SOON));
    assert!(session.at_prompt(true));
    assert_eq!(session.front_command(), Some(vec!["zsh".to_owned()]));
    assert_eq!(session.folder().as_deref(), Some(Path::new("/tmp")));
    session.type_in("sleep 30\n", &[]).unwrap();
    assert_eq!(session.wait(None, Since::Typed, SOON), Until::Running);
    assert!(!session.at_prompt(true));
    assert_eq!(
        session.front_command(),
        Some(vec!["sleep".to_owned(), "30".to_owned()])
    );
}

#[test]
fn the_title_and_the_process_in_front_are_heard_as_the_daemon_tells_them() {
    let (daemon, session) = open("");
    let fronts = Arc::new(std::sync::Mutex::new(vec![]));
    let heard = Arc::clone(&fronts);
    session.on_front(move |name| heard.lock().unwrap().push(name.map(str::to_owned)));
    let titles = Arc::new(std::sync::Mutex::new(vec![]));
    let heard = Arc::clone(&titles);
    session.on_title(move |title| heard.lock().unwrap().push(title.to_owned()));
    tell(&daemon, &session, "title", json!({ "title": "build" }));
    let front =
        json!({ "foreground": { "pid": 9, "argv": ["/usr/bin/node", "/x/claude"], "cwd": "/w" } });
    tell(&daemon, &session, "foreground", front);
    until(|| titles.lock().unwrap().last().map(String::as_str) == Some("build"));
    until(|| fronts.lock().unwrap().last() == Some(&Some("claude".to_owned())));
    assert_eq!(session.folder().as_deref(), Some(Path::new("/w")));
}

#[test]
fn the_terminal_a_process_runs_in_is_the_daemons_answer() {
    let daemon = terminals(4);
    let session = Session::open(&daemon.client, &opening("sleep 30", "")).unwrap();
    let pid = daemon.stand_in.pid(session.id()).unwrap();
    assert_eq!(
        Session::of_process(&daemon.client, pid).as_deref(),
        Some(session.id())
    );
    assert_eq!(Session::of_process(&daemon.client, 3), None);
}

/// Waits up to five seconds for `done`.
pub(super) fn until(done: impl Fn() -> bool) {
    let deadline = std::time::Instant::now() + SOON;
    while !done() {
        assert!(std::time::Instant::now() < deadline, "not in time");
        std::thread::yield_now();
        let (lock, wake) = (std::sync::Mutex::new(()), std::sync::Condvar::new());
        let _ = wake.wait_timeout(lock.lock().unwrap(), Duration::from_millis(10));
    }
}
