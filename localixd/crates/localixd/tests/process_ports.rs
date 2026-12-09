//! The contract of the process adapter's ports (AGENTS.md R6, LS-CORE-4), `ProcessTree` and
//! `Pty`, through the adapter's public calls with the test kit's plain program (`test-program`),
//! never a shell: the same suite runs unchanged on every system the daemon is built for. A tree
//! is gone when the output every member holds ends.

#![allow(clippy::unwrap_used, clippy::panic, reason = "test code")]

use std::collections::BTreeMap;
use std::future::Future;
use std::time::Duration;

use localixd_conformance::test_program;
use localixd_process::pty::{self, Control, Opening, Sink, Size};
use localixd_process::{Ended, Exit, Launch, Launched, Program, Run, launch, run};
use tokio::io::{AsyncBufReadExt as _, AsyncReadExt as _, BufReader};
use tokio::sync::mpsc;

/// How long one case may take, start to end; far past any grace here.
const DEADLINE: Duration = Duration::from_secs(20);

async fn within<T>(case: impl Future<Output = T>) -> T {
    tokio::time::timeout(DEADLINE, case)
        .await
        .unwrap_or_else(|_| panic!("the case ends within its deadline"))
}

/// The test program with `args`, given nothing of this process's environment.
fn program(args: &[&str]) -> Program {
    Program::new(test_program()).args(args)
}

#[tokio::test]
async fn a_run_ends_with_the_programs_own_code_and_output() {
    let output = within(run(&Run::new(program(&["say", "hello", "3"]))))
        .await
        .unwrap();
    assert_eq!(output.ended, Ended::Exit(Exit::Code(3)));
    assert_eq!(String::from_utf8_lossy(&output.stdout).trim_end(), "hello");
}

#[tokio::test]
async fn a_run_cut_at_its_limit_is_killed() {
    let output = within(run(&Run::new(program(&["flood"])).limit(1000)))
        .await
        .unwrap();
    assert!(output.cut && output.stdout.len() == 1000);
    assert!(
        matches!(output.ended, Ended::Exit(Exit::Killed(_))),
        "{:?}",
        output.ended
    );
}

#[tokio::test]
async fn a_stopped_launch_takes_everything_it_started() {
    within(async {
        let tree = Launch::new(program(&["tree"])).grace(Duration::from_millis(300));
        let Launched {
            stdout,
            life,
            stdin: _stdin,
        } = launch(&tree).await.unwrap();
        let mut stdout = BufReader::new(stdout);
        // The child shares the stdout and says `up` when it starts, which can come before or
        // after the parent's `child:` line.
        let mut line = String::new();
        while !line.starts_with("child:") {
            line.clear();
            let read = stdout.read_line(&mut line).await.unwrap();
            assert!(read > 0, "the output ended before the child was named");
        }
        let finished = life.run(async {}).await.unwrap();
        assert!(finished.stopped);
        assert!(
            matches!(finished.exit, Exit::Killed(_)),
            "{:?}",
            finished.exit
        );
        let mut rest = Vec::new();
        stdout.read_to_end(&mut rest).await.unwrap();
    })
    .await;
}

/// Output handed on into a channel the test reads.
struct Into(mpsc::Sender<Vec<u8>>);

impl Sink for Into {
    fn output(&mut self, bytes: Vec<u8>) -> impl Future<Output = bool> + Send {
        let sender = self.0.clone();
        async move { sender.send(bytes).await.is_ok() }
    }
}

/// A terminal running the test program with `args`: what it printed, its control, its end.
struct Running {
    output: mpsc::Receiver<Vec<u8>>,
    seen: String,
    control: mpsc::Sender<Control>,
    ended: tokio::task::JoinHandle<Exit>,
}

impl Running {
    async fn open(words: &[&str]) -> Self {
        let mut argv = vec![test_program().display().to_string()];
        argv.extend(words.iter().map(|word| (*word).to_owned()));
        let opening = Opening {
            helper: env!("CARGO_BIN_EXE_localixd").into(),
            argv,
            cwd: std::env::temp_dir(),
            env: BTreeMap::from([("TERM".to_owned(), "xterm-256color".to_owned())]),
            size: Size { cols: 80, rows: 24 },
        };
        let terminal = pty::open(&opening).await.unwrap();
        let (sink, output) = mpsc::channel(16);
        let (control, controlled) = mpsc::channel(16);
        let ended =
            tokio::spawn(async move { terminal.run(controlled, Into(sink)).await.unwrap() });
        Self {
            output,
            seen: String::new(),
            control,
            ended,
        }
    }

    /// Reads until what was printed holds `needle`.
    async fn until(&mut self, needle: &str) {
        while !self.seen.contains(needle) {
            let Some(bytes) = self.output.recv().await else {
                panic!("the output ended before {needle:?}: {:?}", self.seen);
            };
            self.seen.push_str(&String::from_utf8_lossy(&bytes));
        }
    }

    /// The program's end, its output read to the end alongside.
    async fn ended(mut self) -> Exit {
        let reading = tokio::spawn(async move { while self.output.recv().await.is_some() {} });
        let exit = self.ended.await.unwrap();
        reading.await.unwrap();
        exit
    }
}

#[tokio::test]
async fn a_terminals_program_is_heard_and_its_code_comes_back() {
    within(async {
        let mut terminal = Running::open(&["say", "hello", "3"]).await;
        terminal.until("hello").await;
        assert_eq!(terminal.ended().await, Exit::Code(3));
    })
    .await;
}

#[tokio::test]
async fn what_is_typed_in_a_terminal_is_read_by_its_program() {
    within(async {
        let mut terminal = Running::open(&["echo"]).await;
        terminal.until("ready").await;
        terminal
            .control
            .send(Control::Input(b"hello\r".to_vec()))
            .await
            .unwrap();
        terminal.until("got:hello.").await;
        assert_eq!(terminal.ended().await, Exit::Code(0));
    })
    .await;
}

#[tokio::test]
async fn a_closed_terminal_takes_everything_its_program_started() {
    within(async {
        let mut terminal = Running::open(&["tree"]).await;
        terminal.until("child:").await;
        terminal.control.send(Control::Close).await.unwrap();
        // Its end comes only once the output every member holds has ended.
        assert!(matches!(terminal.ended().await, Exit::Killed(_)));
    })
    .await;
}
