//! The PTY adapter (`localixd_process::pty`) with real programs, through the daemon's own binary
//! re-run as `localixd __pty-exec`: what a program prints arrives, what is typed is echoed by the
//! terminal and read by the program, a new size is seen, a stop takes the program's whole group,
//! and its exit code comes back (LXD-032, S3). Each run is bounded by one deadline. A case's
//! program is the system's own shell: `/bin/sh` on Unix, Windows PowerShell in a pseudo console
//! on Windows, each given the same script in its own words.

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
        self.until_seen(needle, |seen| seen.contains(needle)).await
    }

    /// The output read until `done` holds of all of it; `what` names what is waited for.
    async fn until_seen(&mut self, what: &str, done: impl Fn(&str) -> bool) -> String {
        while !done(&self.seen) {
            let Some(bytes) = self.output.recv().await else {
                panic!("the output ended before {what:?}: {:?}", self.seen);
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

/// What a person's Return sends: a terminal reads it as the end of a line on either system.
const ENTER: &[u8] = b"\r";

/// The script `unix` run by `/bin/sh -c`, or on Windows `windows` by PowerShell, in a terminal
/// of 80 by 24.
async fn open(unix: &str, windows: &str) -> Running {
    let script = if cfg!(windows) { windows } else { unix };
    open_by(env!("CARGO_BIN_EXE_localixd").into(), script).await
}

/// The system's shell running `script`, and the environment it needs to start.
fn shell(script: &str) -> (Vec<String>, BTreeMap<String, String>) {
    let mut env = BTreeMap::from([("TERM".to_owned(), "xterm-256color".to_owned())]);
    if cfg!(windows) {
        let root = std::env::var("SYSTEMROOT").unwrap_or_else(|_| r"C:\Windows".to_owned());
        let path = format!(r"{root}\System32;{root}\System32\WindowsPowerShell\v1.0");
        env.extend([("PATH".to_owned(), path), ("SYSTEMROOT".to_owned(), root)]);
        let argv = [
            "powershell.exe",
            "-NoLogo",
            "-NoProfile",
            "-Command",
            script,
        ];
        return (argv.map(str::to_owned).to_vec(), env);
    }
    env.insert("PATH".to_owned(), "/usr/bin:/bin".to_owned());
    (["/bin/sh", "-c", script].map(str::to_owned).to_vec(), env)
}

/// Whether the process `pid` still runs (a zombie its new parent has not reaped is not running).
fn runs(pid: &str) -> bool {
    if cfg!(windows) {
        let filter = format!("PID eq {pid}");
        let listed = std::process::Command::new("tasklist")
            .args(["/FI", &filter, "/NH", "/FO", "CSV"])
            .output()
            .unwrap();
        return String::from_utf8_lossy(&listed.stdout).contains(&format!("\"{pid}\""));
    }
    let state = std::process::Command::new("ps")
        .args(["-o", "stat=", "-p", pid])
        .output()
        .unwrap();
    let state = String::from_utf8_lossy(&state.stdout);
    !(state.trim().is_empty() || state.trim().starts_with('Z'))
}

/// `script` in a terminal whose program is started by `helper`, as the daemon's binary would.
async fn open_by(helper: std::path::PathBuf, script: &str) -> Running {
    let folder = std::env::temp_dir();
    let (argv, env) = shell(script);
    let opening = Opening {
        helper,
        argv,
        cwd: folder,
        env,
        size: Size::cells(80, 24),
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
        let mut terminal = open(
            "printf ready; read line; printf 'got:%s.' \"$line\"",
            "Write-Host -NoNewline ready; $line = Read-Host; Write-Host -NoNewline \"got:$line.\"",
        )
        .await;
        terminal.until("ready").await;
        terminal
            .send(Control::Input([b"hello", ENTER].concat()))
            .await;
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
        let size = "Write-Host \"$([Console]::WindowHeight) $([Console]::WindowWidth)\"";
        let mut terminal = open(
            "stty size; read x; stty size; printf done",
            &format!("{size}; $null = Read-Host; {size}; Write-Host -NoNewline done"),
        )
        .await;
        terminal.until("24 80").await;
        terminal.send(Control::Resize(Size::cells(120, 40))).await;
        terminal.send(Control::Input(ENTER.to_vec())).await;
        terminal.until("40 120").await;
        terminal.until("done").await;
        assert_eq!(terminal.ended().await, Exit::Code(0));
    })
    .await;
}

#[tokio::test]
async fn a_stop_takes_the_whole_group() {
    within(async {
        let mut terminal = open(
            "sleep 1000 & printf 'pid:%s.' $!; wait",
            "$p = Start-Process powershell.exe -ArgumentList '-NoProfile','-Command','Start-Sleep 1000' \
             -NoNewWindow -PassThru; Write-Host -NoNewline \"pid:$($p.Id).\"; $p.WaitForExit()",
        )
        .await;
        // The pid after its mark; a `.` before the mark (a console's title names `….exe`) is
        // not its end.
        let seen = terminal
            .until_seen("pid:….", |seen| {
                seen.split("pid:").nth(1).is_some_and(|rest| rest.contains('.'))
            })
            .await;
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
        // The system ends it a moment after it was killed, later on a busy machine.
        let mut looks = 0;
        while runs(&pid) {
            assert!(looks < 100, "the background child {pid} still runs");
            looks += 1;
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    })
    .await;
}

#[tokio::test]
async fn the_exit_code_comes_back() {
    within(async {
        let terminal = open("printf bye; exit 3", "Write-Host -NoNewline bye; exit 3").await;
        assert_eq!(terminal.ended().await, Exit::Code(3));
    })
    .await;
}

#[tokio::test]
async fn the_program_has_the_terminal_as_its_own() {
    within(async {
        let mut terminal = open(
            "tty; printf 'term:%s.' \"$TERM\"",
            "Write-Host -NoNewline \"out:$([Console]::IsOutputRedirected) term:$env:TERM.\"",
        )
        .await;
        let seen = terminal.until("term:xterm-256color.").await;
        // A terminal of its own: Unix names its device, Windows writes to the console itself.
        let own = if cfg!(windows) {
            seen.contains("out:False")
        } else {
            seen.starts_with("/dev/")
        };
        assert!(own, "{seen:?}");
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
