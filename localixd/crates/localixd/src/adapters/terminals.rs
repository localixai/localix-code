//! The terminals' PTYs as the shell drives them (`localixd_process::pty`): one task per terminal,
//! no thread and no poll (E5). The core's calls reach a terminal's task through its bounded
//! control channel; its program's process id, its output, and the process in front of it (with
//! how the terminal takes typing) come back as mail, and a full mailbox holds the program's
//! output back (S6). A call that finds the channel full (the task is waiting to hand on output)
//! waits in a lane of the terminal's own: the typing in order, bounded, and only the newest size;
//! the shell sends it on when the channel has room, while it waits for its next mail, so neither
//! a keystroke nor a resize is lost and the shell never waits on a terminal (LXD-048).
//! Closing drops the channel, which stops the program's group (SIGHUP, then SIGKILL);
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
/// The most typing kept for one terminal while its channel is full: a paste far past any a person
/// makes; past it the rest is dropped and said.
const TYPED_MOST: usize = 1 << 20;

/// Every open terminal's control channel, and what waits for room in each.
pub(super) struct TerminalsLink {
    mailbox: Mailbox,
    log: Logger,
    open: BTreeMap<TerminalId, mpsc::Sender<Control>>,
    waiting: BTreeMap<TerminalId, Waiting>,
}

/// What waits for room in one terminal's channel: the typing in order, the newest size.
#[derive(Default)]
struct Waiting {
    typed: Vec<u8>,
    size: Option<Size>,
}

impl Waiting {
    /// The next call to send: the typing first, as it was typed before any later size.
    fn next(&mut self) -> Option<Control> {
        if self.typed.is_empty() {
            self.size.take().map(Control::Resize)
        } else {
            Some(Control::Input(std::mem::take(&mut self.typed)))
        }
    }

    fn is_empty(&self) -> bool {
        self.typed.is_empty() && self.size.is_none()
    }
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
            waiting: BTreeMap::new(),
        }
    }

    /// Carries out one call of the core's. Never waits on a terminal's task: the shell's task
    /// would wait on one that waits on the shell's mailbox. A call that finds the channel full
    /// waits in the terminal's lane ([`Self::flush`]).
    pub(super) fn call(&mut self, tasks: &mut JoinSet<()>, call: TerminalCall) {
        match call {
            TerminalCall::Open(open) => self.open(tasks, *open),
            TerminalCall::Input(id, bytes) => self.send(&id, Control::Input(bytes.into_vec())),
            TerminalCall::Resize(id, size) => self.send(&id, Control::Resize(size_of(size))),
            // Its channel dropped is its close, whatever is queued before it.
            TerminalCall::Close(id) => {
                self.open.remove(&id);
                self.waiting.remove(&id);
            }
        }
    }

    /// The core heard a terminal's end: its channel is let go.
    pub(super) fn gone(&mut self, id: &TerminalId) {
        self.open.remove(id);
        self.waiting.remove(id);
    }

    /// Drops every open terminal's control channel on shutdown so each PTY begins closing (S3).
    pub(super) fn close_all(&mut self) {
        self.open.clear();
        self.waiting.clear();
    }

    /// Sends `control` now, or keeps it in the terminal's lane behind what already waits there.
    fn send(&mut self, id: &TerminalId, control: Control) {
        let Some(sender) = self.open.get(id) else {
            return;
        };
        let control = match self.waiting.get(id) {
            Some(_) => control,
            None => match sender.try_send(control) {
                Ok(()) | Err(mpsc::error::TrySendError::Closed(_)) => return,
                Err(mpsc::error::TrySendError::Full(control)) => control,
            },
        };
        let waiting = self.waiting.entry(id.clone()).or_default();
        match control {
            Control::Input(bytes) if waiting.typed.len() + bytes.len() > TYPED_MOST => {
                let line = Log::new(Level::Warn, "terminal.typing_dropped")
                    .with("terminal", id.as_str())
                    .with("bytes", bytes.len());
                self.log.write(&line);
            }
            Control::Input(bytes) => waiting.typed.extend_from_slice(&bytes),
            Control::Resize(size) => waiting.size = Some(size),
            Control::Close => {}
        }
    }

    /// Waits until a terminal whose lane holds something has room, and sends it its next call;
    /// pending while no lane holds anything. Safe to drop at any await: a call is taken out of
    /// its lane only once its room is held.
    pub(super) async fn flush(&mut self) {
        let ready: Vec<_> = self
            .waiting
            .keys()
            .filter_map(|id| Some((id.clone(), self.open.get(id)?.clone())))
            .map(|(id, sender)| Box::pin(async move { (id, sender.reserve_owned().await) }))
            .collect();
        if ready.is_empty() {
            return std::future::pending().await;
        }
        let ((id, room), _, _) = futures::future::select_all(ready).await;
        let Some(waiting) = self.waiting.get_mut(&id) else {
            return;
        };
        match (room, waiting.next()) {
            (Ok(room), Some(control)) => drop(room.send(control)),
            (Err(_), _) | (Ok(_), None) => {}
        }
        if self.waiting.get(&id).is_some_and(Waiting::is_empty) {
            self.waiting.remove(&id);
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

#[cfg(test)]
mod tests;
