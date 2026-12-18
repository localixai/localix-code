//! The terminals' PTYs as the shell drives them (`localixd_process::pty`): one task per terminal,
//! no thread and no poll (E5). The core's calls reach a terminal's task through its bounded
//! control channel; its program's process id, its output, and the process in front of it (with
//! how the terminal takes typing) come back as mail, and a full mailbox holds the program's
//! output back (S6). Closing drops the channel, which stops the program's group (SIGHUP, then SIGKILL);
//! the daemon ending aborts the tasks, and each terminal's group goes with it (S3).

use std::collections::BTreeMap;
use std::path::PathBuf;

use localixd_contracts::ids::TerminalId;
use localixd_core::{
    Bytes, Ended, Foreground, Input, Level, Log, TerminalCall, TerminalEvent, TerminalOpen,
    TerminalSize, Typing,
};
use localixd_process::pty::{self, Control, Opening, Sink, Size};
use localixd_process::{Exit, Signal};
use tokio::sync::mpsc;
use tokio::task::JoinSet;

use super::Mailbox;
use crate::log::Logger;
use crate::shell::Mail;

/// The calls kept for one terminal while its task is busy handing on output.
const CONTROL: usize = 256;

/// Every open terminal's control channel.
pub(super) struct TerminalsLink {
    mailbox: Mailbox,
    log: Logger,
    open: BTreeMap<TerminalId, mpsc::Sender<Control>>,
}

/// A terminal's output, handed to the shell as mail.
struct ToCore {
    id: TerminalId,
    mailbox: Mailbox,
}

impl Sink for ToCore {
    async fn output(&mut self, bytes: Vec<u8>) -> bool {
        let heard = Input::Terminal(self.id.clone(), TerminalEvent::Output(Bytes::new(bytes)));
        self.mailbox.send(Mail::Input(heard)).await.is_ok()
    }

    async fn foreground(&mut self, front: pty::Foreground) -> bool {
        let front = Foreground {
            pid: front.pid,
            argv: front.argv,
            cwd: front.cwd,
            typing: (front.typing).map(|typing| Typing {
                shown: typing.shown,
                by_line: typing.by_line,
            }),
        };
        let heard = Input::Terminal(self.id.clone(), TerminalEvent::Foreground(front));
        self.mailbox.send(Mail::Input(heard)).await.is_ok()
    }
}

impl TerminalsLink {
    pub(super) const fn new(mailbox: Mailbox, log: Logger) -> Self {
        Self {
            mailbox,
            log,
            open: BTreeMap::new(),
        }
    }

    /// Carries out one call of the core's. Never waits on a terminal's task: the shell's task
    /// would wait on one that waits on the shell's mailbox. A call that finds the channel full
    /// is dropped and said in the log (S6).
    pub(super) fn call(&mut self, tasks: &mut JoinSet<()>, call: TerminalCall) {
        match call {
            TerminalCall::Open(open) => self.open(tasks, *open),
            TerminalCall::Input(id, bytes) => self.send(&id, Control::Input(bytes.into_vec())),
            TerminalCall::Resize(id, size) => self.send(&id, Control::Resize(size_of(size))),
            // Its channel dropped is its close, whatever is queued before it.
            TerminalCall::Close(id) => drop(self.open.remove(&id)),
        }
    }

    /// The core heard a terminal's end: its channel is let go.
    pub(super) fn gone(&mut self, id: &TerminalId) {
        self.open.remove(id);
    }

    /// Drops every open terminal's control channel on shutdown so each PTY begins closing (S3).
    pub(super) fn close_all(&mut self) {
        self.open.clear();
    }

    fn send(&self, id: &TerminalId, control: Control) {
        let Some(sender) = self.open.get(id) else {
            return;
        };
        if sender.try_send(control).is_err() {
            let line = Log::new(Level::Warn, "terminal.call_dropped").with("terminal", id.as_str());
            self.log.write(&line);
        }
    }

    fn open(&mut self, tasks: &mut JoinSet<()>, open: TerminalOpen) {
        let (sender, control) = mpsc::channel(CONTROL);
        self.open.insert(open.id.clone(), sender);
        let (mailbox, log) = (self.mailbox.clone(), self.log);
        tasks.spawn(async move {
            let id = open.id.clone();
            let event = run(open, control, mailbox.clone(), log).await;
            drop(mailbox.send(Mail::Input(Input::Terminal(id, event))).await);
        });
    }
}

/// Opens the terminal and runs it to its end: how it ended, or why it could not open.
async fn run(
    open: TerminalOpen,
    control: mpsc::Receiver<Control>,
    mailbox: Mailbox,
    log: Logger,
) -> TerminalEvent {
    let helper = match std::env::current_exe() {
        Ok(helper) => helper,
        Err(error) => return TerminalEvent::Failed(error.to_string()),
    };
    let TerminalOpen {
        id,
        argv,
        cwd,
        env,
        size,
    } = open;
    let opening = Opening {
        helper,
        argv,
        cwd: PathBuf::from(cwd),
        env,
        size: size_of(size),
    };
    let terminal = match pty::open(&opening).await {
        Ok(terminal) => terminal,
        Err(error) => {
            let line = Log::new(Level::Warn, "terminal.not_started").with("error", &error);
            log.write(&line.with("terminal", id.as_str()));
            return TerminalEvent::Failed(error.to_string());
        }
    };
    // Its program's process id, told before anything it writes: which terminal a process runs
    // in is read from it (`terminals/ofProcess`).
    if let Some(pid) = terminal.id() {
        let started = Input::Terminal(id.clone(), TerminalEvent::Started(pid));
        drop(mailbox.send(Mail::Input(started)).await);
    }
    let sink = ToCore {
        id: id.clone(),
        mailbox,
    };
    match terminal.run(control, sink).await {
        Ok(exit) => TerminalEvent::Exited(ended_of(exit)),
        Err(error) => {
            let line = Log::new(Level::Warn, "terminal.wait_failed").with("error", &error);
            log.write(&line.with("terminal", id.as_str()));
            TerminalEvent::Exited(Ended {
                code: None,
                signal: None,
                stopped: false,
            })
        }
    }
}

const fn size_of(size: TerminalSize) -> Size {
    Size {
        cols: size.cols,
        rows: size.rows,
        cell_width: size.cell_width,
        cell_height: size.cell_height,
    }
}

fn ended_of(exit: Exit) -> Ended {
    let (code, signal) = match exit {
        Exit::Code(code) => (Some(code), None),
        Exit::Killed(signal) => (None, signal.map(Signal::number)),
    };
    Ended {
        code,
        signal,
        stopped: false,
    }
}
