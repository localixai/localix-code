//! The binary end to end against a server of its own (terminals only, no window): `open` starts
//! it, the API keeps two projects' tabs apart and stops it. Nothing here opens a window.

use std::path::Path;

use llxcode::harness::{Home, asked};
use serde_json::{Value, json};

fn home(name: &str) -> Home {
    Home::new(env!("CARGO_BIN_EXE_llxcode"), name)
}

/// `method` asked of `home`'s server, which runs.
fn api(home: &Home, method: &str, params: Value) -> Value {
    let (client, _) = home.client();
    asked(&client, method, params)
}

/// Whether `open` reached the server: a test build's server has no window to show, and says so,
/// which is an answer from it.
fn reached(out: &std::process::Output) -> bool {
    out.status.success() || String::from_utf8_lossy(&out.stderr).contains("no window here")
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
fn a_second_serve_is_quiet_and_there_stays_one_server() {
    let home = home("second");
    let tmp = Path::new("/tmp");
    assert!(home.window(tmp, r#"{"action":"list"}"#).0);
    let pid = home.pid().unwrap();
    for _ in 0..3 {
        let again = home.run(tmp, &["serve"]);
        assert_eq!(again.status.code(), Some(0));
        assert!(again.stdout.is_empty(), "{:?}", again.stdout);
        assert!(again.stderr.is_empty(), "{:?}", again.stderr);
    }
    assert_eq!(home.pid(), Some(pid));
    assert!(Home::alive(pid));
    assert!(home.window(tmp, r#"{"action":"list"}"#).0);
}

#[test]
fn clients_racing_to_start_a_server_end_with_one() {
    let home = home("race");
    let tmp = Path::new("/tmp");
    let calls: Vec<_> = (0..8)
        .map(|_| {
            home.command(tmp, &["open", "/tmp"])
                .stdout(std::process::Stdio::piped())
                .stderr(std::process::Stdio::piped())
                .spawn()
                .unwrap()
        })
        .collect();
    for call in calls {
        let out = call.wait_with_output().unwrap();
        assert!(reached(&out), "{:?}", out);
    }
    // The lock names the one that serves; every client reached it.
    let pid = home.pid().unwrap();
    let text = status(&home);
    assert!(text.contains(&format!("pid {pid}")), "{text}");
}

#[test]
fn the_home_places_files_only_and_the_socket_stays_where_every_client_finds_it() {
    let home = home("files");
    let other =
        std::path::PathBuf::from(format!("/tmp/ldk-{}-files-elsewhere", std::process::id()));
    std::fs::create_dir_all(&other).unwrap();
    let mut call = home.command(Path::new("/tmp"), &["open", "/tmp"]);
    let out = Home::finish(call.env("LLXCODE_HOME", &other));
    assert!(reached(&out), "{out:?}");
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
    let mut call = home.command(Path::new("/tmp"), &["open", "/tmp"]);
    let out = Home::finish(
        call.env_remove("LLXCODE_TEST_DIR")
            .env_remove("LLXCODE_HOME"),
    );
    assert_eq!(out.status.code(), Some(3), "{out:?}");
    assert!(!Path::new("/nonexistent").exists());
}

#[test]
fn a_server_of_another_build_is_reached_and_a_second_serve_starts_nothing() {
    let home = home("builds");
    let tmp = Path::new("/tmp");
    home.start(&[("LLXCODE_BUILD", "build-a")]);
    let pid = home.pid().unwrap();
    let mut again = home.command(tmp, &["serve"]);
    let again = Home::finish(again.env("LLXCODE_BUILD", "build-b"));
    assert_eq!(again.status.code(), Some(0));
    assert!(
        again.stdout.is_empty() && again.stderr.is_empty(),
        "{again:?}"
    );
    // The clients reach the one that runs; it is not replaced.
    let (ok, text) = home.window(tmp, r#"{"action":"list"}"#);
    assert!(ok, "{text}");
    let status = status(&home);
    assert!(
        status.contains(&format!("pid {pid}")) && status.contains("build: build-a"),
        "{status}"
    );
}

#[test]
fn a_server_of_another_protocol_is_named_and_never_joined_by_a_second() {
    use std::io::{BufRead, BufReader, Write};
    use std::os::unix::net::UnixListener;
    let home = home("older");
    let tmp = Path::new("/tmp");
    // What a server of another protocol does with a line it does not know: says so, and closes.
    let listener = UnixListener::bind(home.socket()).unwrap();
    let old = std::thread::Builder::new()
        .name("old-app".into())
        .spawn(move || {
            let (stream, _) = listener.accept().unwrap();
            let mut line = String::new();
            BufReader::new(&stream).read_line(&mut line).unwrap();
            let said = "{\"ok\":false,\"text\":\"not a frame: expected value\"}\n";
            (&stream).write_all(said.as_bytes()).unwrap();
        })
        .unwrap();
    let out = home.run(tmp, &["open", "/tmp"]);
    let (ok, text) = (
        out.status.success(),
        String::from_utf8_lossy(&out.stderr).to_string(),
    );
    assert!(!ok && text.contains("another protocol"), "{text}");
    // No second server was started beside it.
    assert_eq!(home.pid(), None);
    old.join().unwrap();
}

#[test]
fn a_listener_that_closes_without_a_word_is_not_called_another_protocol() {
    use std::os::unix::net::UnixListener;
    let home = home("silent");
    let tmp = Path::new("/tmp");
    let listener = UnixListener::bind(home.socket()).unwrap();
    let hang_up = std::thread::Builder::new()
        .name("silent-listener".into())
        .spawn(move || {
            // Accepts and closes, as a server dying in its handshake would.
            let _ = listener.accept();
        })
        .unwrap();
    let out = home.run(tmp, &["open", "/tmp"]);
    let (ok, text) = (
        out.status.success(),
        String::from_utf8_lossy(&out.stderr).to_string(),
    );
    assert!(!ok, "{text}");
    assert!(!text.contains("another protocol"), "{text}");
    hang_up.join().unwrap();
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
    let command = r#"printf 'is=%s:%s:%s.' "${LLXCODE_PANE-none}" "${LLXCODE_PANE_PROJECT-none}" "$(command -v llxcode || echo none)"; sleep 20"#;
    let open = json!({"action": "open", "kind": "terminal", "command": command, "wait_for": "."});
    let (ok, text) = home.window(&project, &open.to_string());
    assert!(ok, "{text}");
    let said: String = text.split_whitespace().collect();
    assert!(said.contains("is=none:none:none."), "{text}");
}
