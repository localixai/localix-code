//! The PTY adapter (`localixd_process::pty`) with real programs, through the daemon's own binary
//! re-run as `localixd __pty-exec`: what a program prints arrives, what is typed is echoed by the
//! terminal and read by the program, a new size is seen, a stop takes the program's whole group,
//! and its exit code comes back (LXD-032, S3). Each run is bounded by one deadline.

#![allow(clippy::unwrap_used, clippy::panic, reason = "test code")]

use std::collections::BTreeMap;
use std::future::Future;
use std::time::Duration;

use localixd_process::Exit;
use localixd_process::pty::{self, Control, Opening, Sink, Size};
use tokio::sync::mpsc;
use tokio::task::JoinHandle;

/// How long one case may take, start to end.
const DEADLINE: Duration = Duration::from_secs(20);

/// Output handed on into a channel the test reads.
struct Into(mpsc::Sender<Vec<u8>>);

impl Sink for Into {
    fn output(&mut self, bytes: Vec<u8>) -> impl Future<Output = bool> + Send {
        let sender = self.0.clone();
        async move { sender.send(bytes).await.is_ok() }
    }
}

/// A running terminal: what it prints, its control, and its end.
struct Running {
    output: mpsc::Receiver<Vec<u8>>,
    seen: String,
    control: mpsc::Sender<Control>,
    ended: JoinHandle<Exit>,
}

impl Running {
    /// Reads until what was printed holds `needle`; everything printed so far.
    async fn until(&mut self, needle: &str) -> String {
        while !self.seen.contains(needle) {
            let Some(bytes) = self.output.recv().await else {
                panic!("the output ended before {needle:?}: {:?}", self.seen);
            };
            self.seen.push_str(&String::from_utf8_lossy(&bytes));
        }
        self.seen.clone()
    }

    async fn send(&self, control: Control) {
        self.control.send(control).await.unwrap();
    }

    /// The program's end, its output read to the end alongside.
    async fn ended(mut self) -> Exit {
        let reading = tokio::spawn(async move { while self.output.recv().await.is_some() {} });
        let exit = self.ended.await.unwrap();
        reading.await.unwrap();
        exit
    }
}

/// `script` run by `/bin/sh -c` in a terminal of 80 by 24.
async fn open(script: &str) -> Running {
    open_by(env!("CARGO_BIN_EXE_localixd").into(), script).await
}

/// `script` in a terminal whose program is started by `helper`, as the daemon's binary would.
async fn open_by(helper: std::path::PathBuf, script: &str) -> Running {
    let folder = std::env::temp_dir();
    let env = BTreeMap::from([
        ("PATH".to_owned(), "/usr/bin:/bin".to_owned()),
        ("TERM".to_owned(), "xterm-256color".to_owned()),
    ]);
    let opening = Opening {
        helper,
        argv: vec!["/bin/sh".to_owned(), "-c".to_owned(), script.to_owned()],
        cwd: folder,
        env,
        size: Size { cols: 80, rows: 24 },
    };
    let terminal = pty::open(&opening).await.unwrap();
    let (sink, output) = mpsc::channel(16);
    let (control, controlled) = mpsc::channel(16);
    let ended = tokio::spawn(async move { terminal.run(controlled, Into(sink)).await.unwrap() });
    Running {
        output,
        seen: String::new(),
        control,
        ended,
    }
}

async fn within<T>(case: impl Future<Output = T>) -> T {
    tokio::time::timeout(DEADLINE, case)
        .await
        .unwrap_or_else(|_| panic!("the case ends within its deadline"))
}

#[tokio::test]
async fn what_is_typed_is_echoed_and_read_by_the_program() {
    within(async {
        let mut terminal = open("printf ready; read line; printf 'got:%s.' \"$line\"").await;
        terminal.until("ready").await;
        terminal.send(Control::Input(b"hello\n".to_vec())).await;
        let seen = terminal.until("got:hello.").await;
        // The terminal echoes what is typed before the program answers it.
        let echoed = seen.find("hello").unwrap();
        assert!(echoed < seen.find("got:").unwrap(), "{seen:?}");
        assert_eq!(terminal.ended().await, Exit::Code(0));
    })
    .await;
}

#[tokio::test]
async fn a_new_size_is_seen_by_the_program() {
    within(async {
        let mut terminal = open("stty size; read x; stty size; printf done").await;
        terminal.until("24 80").await;
        terminal
            .send(Control::Resize(Size {
                cols: 120,
                rows: 40,
            }))
            .await;
        terminal.send(Control::Input(b"\n".to_vec())).await;
        terminal.until("40 120").await;
        terminal.until("done").await;
        assert_eq!(terminal.ended().await, Exit::Code(0));
    })
    .await;
}

#[tokio::test]
async fn a_stop_takes_the_whole_group() {
    within(async {
        let mut terminal = open("sleep 1000 & printf 'pid:%s.' $!; wait").await;
        let seen = terminal.until(".").await;
        let pid = seen
            .split("pid:")
            .nth(1)
            .and_then(|rest| rest.split('.').next())
            .unwrap()
            .trim()
            .to_owned();
        terminal.send(Control::Close).await;
        let exit = terminal.ended().await;
        assert!(matches!(exit, Exit::Killed(_)), "{exit:?}");
        // Gone, or a zombie its new parent has not reaped yet: nothing of it runs.
        let state = std::process::Command::new("ps")
            .args(["-o", "stat=", "-p", &pid])
            .output()
            .unwrap();
        let state = String::from_utf8_lossy(&state.stdout);
        assert!(
            state.trim().is_empty() || state.trim().starts_with('Z'),
            "the background child {pid} still runs: {state:?}"
        );
    })
    .await;
}

#[tokio::test]
async fn the_exit_code_comes_back() {
    within(async {
        let terminal = open("printf bye; exit 3").await;
        assert_eq!(terminal.ended().await, Exit::Code(3));
    })
    .await;
}

#[tokio::test]
async fn the_program_has_the_terminal_as_its_own() {
    within(async {
        let mut terminal = open("tty; printf 'term:%s.' \"$TERM\"").await;
        let seen = terminal.until("term:xterm-256color.").await;
        assert!(seen.starts_with("/dev/"), "{seen:?}");
        assert_eq!(terminal.ended().await, Exit::Code(0));
    })
    .await;
}

// A `/bin/sh` script that ignores SIGINT and SIGQUIT: Unix's signals.
#[cfg(unix)]
#[tokio::test]
async fn a_daemon_started_ignoring_interrupt_hands_its_programs_the_default() {
    // The daemon run as `localixd &` by a script, which starts it ignoring SIGINT and SIGQUIT: a
    // program of its terminal still ends on Ctrl-C.
    let folder = tempfile::tempdir().unwrap();
    let helper = folder.path().join("ignoring");
    let daemon = env!("CARGO_BIN_EXE_localixd");
    std::fs::write(
        &helper,
        format!("#!/bin/sh\ntrap '' INT QUIT\nexec '{daemon}' \"$@\"\n"),
    )
    .unwrap();
    let mode = std::os::unix::fs::PermissionsExt::from_mode(0o700);
    std::fs::set_permissions(&helper, mode).unwrap();
    within(async {
        let running = open_by(helper, "kill -INT $$; echo survived").await;
        let exit = running.ended().await;
        assert!(
            matches!(exit, Exit::Killed(Some(signal)) if signal.number() == 2),
            "SIGINT ends the program: {exit:?}"
        );
    })
    .await;
}
