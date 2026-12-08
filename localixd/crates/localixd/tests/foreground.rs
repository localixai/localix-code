//! The process in front of a terminal, read from the system by the PTY adapter
//! (`localixd_process::pty`) with real programs: the shell first, the command it gives the
//! terminal to while that runs (one that prints nothing included), then the shell again; each
//! told once. Each run is bounded by one deadline. The shell is the system's: `/bin/sh` on Unix,
//! Windows PowerShell in a pseudo console on Windows, its command `sleep` or `ping`.

#![allow(clippy::unwrap_used, clippy::panic, reason = "test code")]

use std::collections::BTreeMap;
use std::future::Future;
use std::time::Duration;

use localixd_os::{Native, Places as _};
use localixd_process::Exit;
use localixd_process::pty::{self, Control, Foreground, Opening, Sink, Size};
use tokio::sync::mpsc;

/// How long the case may take, start to end.
const DEADLINE: Duration = Duration::from_secs(20);

/// What a terminal says: its output, and the process in front.
#[derive(Debug)]
enum Heard {
    Output(Vec<u8>),
    Front(Foreground),
}

struct Into(mpsc::Sender<Heard>);

impl Sink for Into {
    fn output(&mut self, bytes: Vec<u8>) -> impl Future<Output = bool> + Send {
        let sender = self.0.clone();
        async move { sender.send(Heard::Output(bytes)).await.is_ok() }
    }

    fn foreground(&mut self, front: Foreground) -> impl Future<Output = bool> + Send {
        let sender = self.0.clone();
        async move { sender.send(Heard::Front(front)).await.is_ok() }
    }
}

/// Reads until the output holds `needle`; the processes told in front meanwhile.
async fn until(
    heard: &mut mpsc::Receiver<Heard>,
    seen: &mut String,
    needle: &str,
) -> Vec<Foreground> {
    let mut fronts = Vec::new();
    while !seen.contains(needle) {
        match heard.recv().await {
            Some(Heard::Output(bytes)) => seen.push_str(&String::from_utf8_lossy(&bytes)),
            Some(Heard::Front(front)) => fronts.push(front),
            None => panic!("the output ended before {needle:?}: {seen:?}"),
        }
    }
    fronts
}

/// Reads until a process is told in front; the output meanwhile is kept in `seen`.
async fn next_front(heard: &mut mpsc::Receiver<Heard>, seen: &mut String) -> Foreground {
    loop {
        match heard.recv().await {
            Some(Heard::Output(bytes)) => seen.push_str(&String::from_utf8_lossy(&bytes)),
            Some(Heard::Front(front)) => return front,
            None => panic!("the output ended with no process told in front: {seen:?}"),
        }
    }
}

/// The shell's argv for `script`, its environment, and the command it runs in front, as the
/// system says that command's argv.
fn shell() -> (Vec<String>, BTreeMap<String, String>, Vec<String>) {
    let own = |words: &[&str]| {
        words
            .iter()
            .map(|word| (*word).to_owned())
            .collect::<Vec<_>>()
    };
    if cfg!(windows) {
        let root = std::env::var("SYSTEMROOT").unwrap_or_else(|_| r"C:\Windows".to_owned());
        let ping = format!(r"{root}\System32\PING.EXE");
        let script = format!(
            "Write-Host -NoNewline ready; $null = Read-Host; & '{ping}' -n 2 127.0.0.1 | Out-Null; \
             Write-Host -NoNewline back; $null = Read-Host"
        );
        let path = format!(r"{root}\System32;{root}\System32\WindowsPowerShell\v1.0");
        // The names a program has, as the daemon's base environment passes them: without them
        // PowerShell takes `PING.EXE` for a document and runs nothing in front.
        let pathext = std::env::var("PATHEXT").unwrap_or_else(|_| ".COM;.EXE;.BAT;.CMD".to_owned());
        let env = BTreeMap::from([
            ("PATH".to_owned(), path),
            ("PATHEXT".to_owned(), pathext),
            ("SYSTEMROOT".to_owned(), root),
        ]);
        let argv = own(&[
            "powershell.exe",
            "-NoLogo",
            "-NoProfile",
            "-Command",
            &script,
        ]);
        return (argv, env, own(&[&ping, "-n", "2", "127.0.0.1"]));
    }
    // `set -m`: the shell runs each command in a group of its own and gives it the terminal,
    // as an interactive shell does; `sleep` prints nothing while it is in front.
    let script = "set -m; printf ready; read x; sleep 1; printf back; read y";
    let env = BTreeMap::from([("PATH".to_owned(), "/usr/bin:/bin".to_owned())]);
    (own(&["/bin/sh", "-c", script]), env, own(&["sleep", "1"]))
}

/// Whether two programs' names are the same file, as the system compares them.
fn same_program(a: &str, b: &str) -> bool {
    if cfg!(windows) {
        let name = |path: &str| {
            let file = path
                .trim_matches('"')
                .rsplit(['\\', '/'])
                .next()
                .unwrap_or_default();
            file.to_lowercase().trim_end_matches(".exe").to_owned()
        };
        return name(a) == name(b);
    }
    a == b
}

#[tokio::test]
async fn the_shell_then_its_command_then_the_shell_are_in_front() {
    tokio::time::timeout(DEADLINE, async {
        let folder = tempfile::tempdir().unwrap();
        let cwd = Native::real(folder.path()).unwrap();
        let (argv, env, command) = shell();
        let opening = Opening {
            helper: env!("CARGO_BIN_EXE_localixd").into(),
            argv: argv.clone(),
            cwd: cwd.clone(),
            env,
            size: Size { cols: 80, rows: 24 },
        };
        let terminal = pty::open(&opening).await.unwrap();
        let leader = terminal.id().unwrap();
        let (sink, mut heard) = mpsc::channel(16);
        let (control, controlled) = mpsc::channel(16);
        let ended =
            tokio::spawn(async move { terminal.run(controlled, Into(sink)).await.unwrap() });
        let mut seen = String::new();
        // The front is told after the output whose read found it: with the word, or after it where
        // the system's console wrote first (Windows draws its screen before the shell speaks).
        let mut fronts = until(&mut heard, &mut seen, "ready").await;
        if fronts.is_empty() {
            fronts.push(next_front(&mut heard, &mut seen).await);
        }
        let shell = &fronts[0];
        assert_eq!(shell.pid, leader);
        let program = shell.argv.first().map_or("", String::as_str);
        assert!(same_program(program, &argv[0]), "{shell:?}");
        // The folder as the system writes it (Windows ends a process's folder with `\`).
        let read = shell.cwd.as_deref().map(|read| read.trim_end_matches('\\'));
        assert_eq!(read, Some(cwd.to_str().unwrap()));
        control.send(Control::Input(b"\r".to_vec())).await.unwrap();
        let mut fronts = until(&mut heard, &mut seen, "back").await;
        while fronts.len() < 2 || fronts.last().is_some_and(|front| front.pid != leader) {
            fronts.push(next_front(&mut heard, &mut seen).await);
        }
        let told = fronts
            .first()
            .map_or_else(Vec::new, |front| front.argv.clone());
        let same = told.len() == command.len()
            && told.iter().zip(&command).all(|(a, b)| same_program(a, b));
        assert!(same, "the command, though it prints nothing: {fronts:?}");
        assert_ne!(fronts[0].pid, leader);
        assert_eq!(fronts[1].pid, leader, "the shell again: {fronts:?}");
        assert_eq!(fronts.len(), 2, "each told once: {fronts:?}");
        control.send(Control::Input(b"\r".to_vec())).await.unwrap();
        let reading = tokio::spawn(async move { while heard.recv().await.is_some() {} });
        assert_eq!(ended.await.unwrap(), Exit::Code(0));
        reading.await.unwrap();
    })
    .await
    .unwrap_or_else(|_| panic!("the case ends within its deadline"));
}
