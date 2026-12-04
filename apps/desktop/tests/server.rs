//! The app end to end against a home of its own (terminals only, no window): opened as the
//! person opens it, with no argument, it serves; a second one opened asks it for the window;
//! the API keeps two projects' tabs apart and stops it. Nothing here opens a window.

use std::path::Path;

use localix_code::harness::{Home, asked};
use serde_json::{Value, json};

fn home(name: &str) -> Home {
    Home::new(env!("CARGO_BIN_EXE_localix-code"), name)
}

/// `method` asked of `home`'s server, which runs.
fn api(home: &Home, method: &str, params: Value) -> Value {
    let (client, _) = home.client();
    asked(&client, method, params)
}

/// What `app/status` says.
fn status(home: &Home) -> String {
    api(home, "app/status", json!({}))["text"]
        .as_str()
        .unwrap_or_default()
        .to_string()
}

#[test]
fn two_projects_work_in_terminals_of_their_own() {
    let home = home("two");
    let (a, b) = (Path::new("/tmp"), Path::new("/var"));
    let program = r#"sh -c 'printf "name? "; read n; echo hello $n; sleep 30'"#;
    let open = serde_json::json!({"action": "open", "kind": "terminal", "command": program, "wait_for": "name?"});
    let (ok, text) = home.window(a, &open.to_string());
    assert!(
        ok && text.contains("t1") && text.contains("name?"),
        "{text}"
    );

    let type_in = r#"{"action":"interact","tab":"t1","input":"bob\n","wait_for":"hello bob"}"#;
    let (ok, text) = home.window(a, type_in);
    assert!(ok && text.contains("hello bob"), "{text}");

    // The other project sees none of it, and cannot act in it.
    let (ok, text) = home.window(b, r#"{"action":"list"}"#);
    assert!(ok && text.contains("No tabs"), "{text}");
    let (ok, text) = home.window(b, type_in);
    assert!(!ok && text.contains("among yours"), "{text}");
    let (ok, text) = home.window(a, r#"{"action":"list"}"#);
    assert!(ok && text.contains("t1 (terminal)"), "{text}");

    assert!(status(&home).contains("terminals: 1"), "{}", status(&home));

    let end = api(&home, "window/end", json!({"project": "/tmp"}));
    assert_eq!(end["text"], "Closed 1 tab.");
    let (_, text) = home.window(a, r#"{"action":"list"}"#);
    assert!(text.contains("No tabs"), "{text}");
}

#[test]
fn a_program_that_ends_is_not_kept_and_a_field_a_tab_does_not_take_is_refused() {
    let home = home("ends");
    let tmp = Path::new("/tmp");
    let (ok, text) = home.window(
        tmp,
        r#"{"action":"open","kind":"terminal","command":"echo done-here"}"#,
    );
    assert!(
        ok && text.contains("done-here") && text.contains("ended"),
        "{text}"
    );
    let (ok, text) = home.window(tmp, r#"{"action":"list"}"#);
    assert!(ok && text.contains("No tabs"), "{text}");
    let (ok, text) = home.window(
        tmp,
        r#"{"action":"open","kind":"terminal","command":"sleep 20","goal":"x"}"#,
    );
    assert!(!ok && text.contains("`goal`"), "{text}");
}

#[test]
fn the_server_stops_and_its_socket_goes() {
    let home = home("stop");
    let tmp = Path::new("/tmp");
    let (ok, _) = home.window(tmp, r#"{"action":"list"}"#);
    assert!(ok);
    let pid = home.pid().unwrap();
    assert!(home.socket().exists());
    assert_eq!(api(&home, "app/quit", json!({}))["text"], "quitting");
    Home::wait_gone(pid);
    assert!(!Home::alive(pid), "the server still runs");
    assert!(!home.socket().exists());
}

#[test]
fn an_app_opened_while_it_runs_asks_it_for_the_window_and_there_stays_one() {
    let home = home("second");
    let tmp = Path::new("/tmp");
    assert!(home.window(tmp, r#"{"action":"list"}"#).0);
    let pid = home.pid().unwrap();
    for _ in 0..3 {
        // A test build's app has no window to show, and the second says so in its log only.
        let again = home.run(tmp);
        assert!(
            again.stdout.is_empty() && again.stderr.is_empty(),
            "{again:?}"
        );
    }
    assert_eq!(home.pid(), Some(pid));
    assert!(Home::alive(pid));
    assert!(home.window(tmp, r#"{"action":"list"}"#).0);
}

#[test]
fn apps_opened_at_once_end_with_one() {
    let home = home("race");
    let tmp = Path::new("/tmp");
    let opened: Vec<_> = (0..8).map(|_| home.command(tmp).spawn().unwrap()).collect();
    let opened = std::sync::Mutex::new(opened);
    let running = || {
        let mut opened = opened.lock().unwrap();
        (opened.iter_mut())
            .filter_map(|app| app.try_wait().unwrap().is_none().then(|| app.id()))
            .collect::<Vec<u32>>()
    };
    // All but the one that serves end; it holds the lock and answers.
    Home::until("all but one ended", || running().len() == 1);
    let pid = home.pid().unwrap();
    assert_eq!(running(), [u32::try_from(pid).unwrap()]);
    let text = status(&home);
    assert!(text.contains(&format!("pid {pid}")), "{text}");
}

#[test]
fn the_home_places_files_only_and_the_socket_stays_where_every_client_finds_it() {
    let home = home("files");
    let other =
        std::path::PathBuf::from(format!("/tmp/ldk-{}-files-elsewhere", std::process::id()));
    std::fs::create_dir_all(&other).unwrap();
    home.start(&[("LOCALIX_CODE_HOME", other.to_str().unwrap())]);
    assert!(home.socket().exists(), "the socket moved with the home");
    assert!(!other.join("desk.sock").exists());
    assert!(!other.join("desk.lock").exists());
    // The log, the comments and the pictures go to the home.
    assert!(other.join("app.log").exists());
    let _ = std::fs::remove_dir_all(&other);
}

#[test]
fn a_test_build_without_its_directory_reaches_nothing() {
    let home = home("unset");
    let mut app = home.command(Path::new("/tmp"));
    let out = Home::finish(
        app.env_remove("LOCALIX_CODE_TEST_DIR")
            .env_remove("LOCALIX_CODE_HOME"),
    );
    assert_eq!(out.status.code(), Some(1), "{out:?}");
    assert!(!Path::new("/nonexistent").exists());
}

#[test]
fn an_app_of_another_build_opened_takes_the_place_of_the_one_that_runs() {
    let home = home("builds");
    let tmp = Path::new("/tmp");
    home.start(&[("LOCALIX_CODE_BUILD", "build-a")]);
    let old = home.pid().unwrap();
    home.start(&[("LOCALIX_CODE_BUILD", "build-b")]);
    Home::until("the new build serves", || {
        home.pid().is_some_and(|pid| pid != old) && status(&home).contains("build: build-b")
    });
    Home::wait_gone(old);
    assert!(!Home::alive(old), "the old build still runs");
    assert!(home.window(tmp, r#"{"action":"list"}"#).0);
}

#[test]
fn quit_is_answered_before_the_app_ends() {
    let home = home("status");
    home.start(&[]);
    let pid = home.pid().unwrap();
    assert_eq!(api(&home, "app/quit", json!({}))["text"], "quitting");
    Home::wait_gone(pid);
    assert!(!Home::alive(pid), "the server still runs");
}

#[test]
fn a_terminal_is_a_plain_terminal_with_nothing_of_the_app_in_it() {
    let home = home("plain");
    let project = home.dir().join("shop");
    std::fs::create_dir_all(project.join(".git")).unwrap();
    let command = r#"printf 'is=%s:%s:%s.' "${LOCALIX_CODE_PANE-none}" "${LOCALIX_CODE_PANE_PROJECT-none}" "$(command -v localix-code || echo none)"; sleep 20"#;
    let open = json!({"action": "open", "kind": "terminal", "command": command, "wait_for": "."});
    let (ok, text) = home.window(&project, &open.to_string());
    assert!(ok, "{text}");
    let said: String = text.split_whitespace().collect();
    assert!(said.contains("is=none:none:none."), "{text}");
}
