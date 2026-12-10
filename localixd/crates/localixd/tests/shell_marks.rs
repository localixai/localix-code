//! The shell of a `shell` terminal (`localixd::shell_marks`) with a real zsh and bash, each where
//! the machine has one (a missing one is skipped, said on stderr): it reads the person's own
//! files, says its prompt, a command's start and end with its exit code (OSC 133) and its folder
//! (OSC 7), and nothing is written into its home; the daemon's file lives in its own folder.
//! Each run is bounded by one deadline.

#![allow(clippy::unwrap_used, clippy::panic, reason = "test code")]

use std::collections::BTreeMap;
use std::future::Future;
use std::path::Path;
use std::time::Duration;

use localixd::log::Logger;
use localixd_process::pty::{self, Control, Opening, Sink, Size};
use tokio::sync::mpsc;

/// How long one shell may take, start to end.
const DEADLINE: Duration = Duration::from_secs(20);

struct Into(mpsc::Sender<Vec<u8>>);

impl Sink for Into {
    fn output(&mut self, bytes: Vec<u8>) -> impl Future<Output = bool> + Send {
        let sender = self.0.clone();
        async move { sender.send(bytes).await.is_ok() }
    }
}

/// Starts the `shell` source's launch for `program` with `home` as the person's home and
/// `daemon` as the daemon's folder, in `folder`; types `typed` once its first prompt is said;
/// everything it prints until it ends.
async fn run(program: &str, home: &Path, daemon: &Path, folder: &Path, typed: &str) -> String {
    let env = BTreeMap::from([
        ("PATH".to_owned(), "/usr/bin:/bin".to_owned()),
        ("HOME".to_owned(), home.to_string_lossy().into_owned()),
        ("SHELL".to_owned(), program.to_owned()),
    ]);
    let shell = localixd::shell_marks::shell(&env, daemon, Logger::from_env(Some("off")));
    let launch = &shell.login;
    let mut vars = launch.env.clone();
    shell.marks.apply(&mut vars);
    vars.insert("TERM".to_owned(), "xterm-256color".to_owned());
    let opening = Opening {
        helper: env!("CARGO_BIN_EXE_localixd").into(),
        argv: launch.argv.clone(),
        cwd: folder.to_owned(),
        env: vars,
        size: Size::cells(200, 24),
    };
    let terminal = pty::open(&opening).await.unwrap();
    let (sink, mut output) = mpsc::channel(64);
    let (control, controlled) = mpsc::channel(16);
    let ended = tokio::spawn(async move { terminal.run(controlled, Into(sink)).await });
    let mut seen = String::new();
    let mut typed_in = false;
    while let Some(bytes) = output.recv().await {
        seen.push_str(&String::from_utf8_lossy(&bytes));
        if !typed_in && seen.contains("\x1b]133;A\x07") {
            typed_in = true;
            control
                .send(Control::Input(typed.as_bytes().to_vec()))
                .await
                .unwrap();
        }
    }
    ended.await.unwrap().unwrap();
    seen
}

/// One shell's run: its own files read, its marks said, nothing written into its home.
#[expect(
    clippy::print_stderr,
    reason = "a shell the machine lacks is skipped, and the run says so"
)]
async fn marks_of(program: &str, own_file: &str) {
    if !Path::new(program).exists() {
        eprintln!("skipped: no {program} here");
        return;
    }
    let home = tempfile::tempdir().unwrap();
    let daemon = tempfile::tempdir().unwrap();
    let folder = home.path().join("a b");
    std::fs::create_dir(&folder).unwrap();
    std::fs::write(home.path().join(own_file), "export OWN_FILE=read\n").unwrap();
    let before = listing(home.path());
    let typed = "echo \"own:$OWN_FILE z:${ZDOTDIR-unset}\"; false\nexit 7\n";
    let seen = tokio::time::timeout(
        DEADLINE,
        run(program, home.path(), daemon.path(), &folder, typed),
    )
    .await
    .unwrap_or_else(|_| panic!("{program} ends within its deadline"));
    assert!(seen.contains("own:read z:unset"), "{program}: {seen:?}");
    let ended = seen
        .find("\x1b]133;D;1\x07")
        .unwrap_or_else(|| panic!("{seen:?}"));
    let started = seen
        .find("\x1b]133;C\x07")
        .unwrap_or_else(|| panic!("{seen:?}"));
    assert!(started < ended, "{program}: a start, then its end");
    assert!(
        seen.contains("/a%20b\x07"),
        "{program}: its folder, escaped: {seen:?}"
    );
    assert_eq!(
        listing(home.path()),
        before,
        "{program}: nothing written into its home"
    );
    assert!(
        daemon.path().join("shell").is_dir(),
        "{program}: its file is the daemon's"
    );
}

/// The names in `folder`, sorted, but the shell's own history, which it keeps as at any terminal.
fn listing(folder: &Path) -> Vec<String> {
    let mut names: Vec<String> = std::fs::read_dir(folder)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .filter(|name| !name.ends_with("_history"))
        .collect();
    names.sort();
    names
}

#[tokio::test]
async fn zsh_reads_its_own_files_and_says_its_marks_and_folder() {
    marks_of("/bin/zsh", ".zshenv").await;
}

#[tokio::test]
async fn bash_reads_its_own_files_and_says_its_marks_and_folder() {
    marks_of("/bin/bash", ".bash_profile").await;
}

// `SHELL` names the shell on Unix; Windows runs its own (`shell_marks`' PowerShell profile).
#[cfg(unix)]
#[tokio::test]
async fn another_shell_starts_as_it_is() {
    let daemon = tempfile::tempdir().unwrap();
    let env = BTreeMap::from([("SHELL".to_owned(), "/bin/sh".to_owned())]);
    let launch =
        localixd::shell_marks::shell(&env, daemon.path(), Logger::from_env(Some("off"))).login;
    assert_eq!(launch.argv, ["/bin/sh", "-l"]);
    assert!(!launch.env.contains_key("ZDOTDIR"));
    assert!(
        !daemon.path().join("shell").exists(),
        "nothing written for it"
    );
}
