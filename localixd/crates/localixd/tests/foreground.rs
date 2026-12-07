//! The process in front of a terminal, read from the system by the PTY adapter
//! (`localixd_process::pty`) with real programs: the shell first, the command it gives the
//! terminal to while that runs (one that prints nothing included), then the shell again; each
//! told once. Each run is bounded by one deadline.

#![allow(clippy::unwrap_used, clippy::panic, reason = "test code")]

use std::collections::BTreeMap;
use std::future::Future;
use std::time::Duration;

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

#[tokio::test]
async fn the_shell_then_its_command_then_the_shell_are_in_front() {
    tokio::time::timeout(DEADLINE, async {
        let folder = tempfile::tempdir().unwrap();
        let cwd = folder.path().canonicalize().unwrap();
        // `set -m`: the shell runs each command in a group of its own and gives it the terminal,
        // as an interactive shell does; `sleep` prints nothing while it is in front.
        let script = "set -m; printf ready; read x; sleep 1; printf back; read y";
        let opening = Opening {
            helper: env!("CARGO_BIN_EXE_localixd").into(),
            argv: vec!["/bin/sh".to_owned(), "-c".to_owned(), script.to_owned()],
            cwd: cwd.clone(),
            env: BTreeMap::from([("PATH".to_owned(), "/usr/bin:/bin".to_owned())]),
            size: Size { cols: 80, rows: 24 },
        };
        let terminal = pty::open(&opening).await.unwrap();
        let leader = terminal.id().unwrap();
        let (sink, mut heard) = mpsc::channel(16);
        let (control, controlled) = mpsc::channel(16);
        let ended =
            tokio::spawn(async move { terminal.run(controlled, Into(sink)).await.unwrap() });
        let mut seen = String::new();
        // The front is told after the output whose read found it.
        let mut fronts = until(&mut heard, &mut seen, "ready").await;
        fronts.push(next_front(&mut heard, &mut seen).await);
        let shell = &fronts[0];
        assert_eq!(
            (shell.pid, shell.argv.first().map(String::as_str)),
            (leader, Some("/bin/sh"))
        );
        assert_eq!(shell.cwd.as_deref(), Some(cwd.to_str().unwrap()));
        control.send(Control::Input(b"\n".to_vec())).await.unwrap();
        let mut fronts = until(&mut heard, &mut seen, "back").await;
        fronts.push(next_front(&mut heard, &mut seen).await);
        let sleep = vec!["sleep".to_owned(), "1".to_owned()];
        assert_eq!(
            fronts.first().map(|front| &front.argv),
            Some(&sleep),
            "the command, though it prints nothing: {fronts:?}"
        );
        assert_ne!(fronts[0].pid, leader);
        assert_eq!(fronts[1].pid, leader, "the shell again: {fronts:?}");
        assert_eq!(fronts.len(), 2, "each told once: {fronts:?}");
        control.send(Control::Input(b"\n".to_vec())).await.unwrap();
        let reading = tokio::spawn(async move { while heard.recv().await.is_some() {} });
        assert_eq!(ended.await.unwrap(), Exit::Code(0));
        reading.await.unwrap();
    })
    .await
    .unwrap_or_else(|_| panic!("the case ends within its deadline"));
}
