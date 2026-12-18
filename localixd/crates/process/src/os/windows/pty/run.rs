//! A Windows terminal's life, one task, as on Unix (`os/unix/pty/run.rs`): its output read as
//! its pipe says it is ready and handed on, what is typed written as its pipe takes it, a new
//! size, its stop and its program's end, every wake an event. The timers are one deadline at a
//! time (E5): the grace between hanging up and ending the job, then the bound on reading what the
//! program left; and one moment to read the process in front, [`SETTLE`] after output.
//!
//! A stop closes the console, which sends what runs in it a close event, as a window closing
//! does; the job is ended at the grace's end. Once the program has ended, what is left of its
//! tree is ended and the console closed, so its output ends once read.

use std::io;

use sysinfo::System;
use tokio::sync::mpsc;
use tokio::time::Instant;

use super::{Terminal, front};
use crate::error::ProcessError;
use crate::group::STOP_GRACE;
use crate::os::windows::job::exit;
use crate::program::Exit;
use crate::pty::front::{self as foreground, Foreground};
use crate::pty::{CHUNK, Control, SETTLE, Sink};

/// The most typed bytes kept for a program that does not read them (S6).
const PENDING: usize = 1024 * 1024;

/// Where a terminal's life stands.
#[derive(Debug, Default)]
struct State {
    /// How the program ended, once it has.
    exited: Option<u32>,
    /// Its output has ended, or stopped being read.
    ended: bool,
    /// The one due moment: the job ended after a stop's grace, or the end of reading.
    deadline: Option<Instant>,
    /// A stop was asked (the console closed).
    closing: bool,
    /// What is typed and not written yet.
    pending: Vec<u8>,
    /// The process in front as last told.
    front: Option<Foreground>,
    /// When the process in front is read.
    settle: Option<Instant>,
}

impl Terminal {
    /// Runs until the program's tree is gone and its output read: returns how it ended.
    ///
    /// # Errors
    /// [`ProcessError::Wait`] when waiting for the program fails; its job is ended then.
    pub(super) async fn run_until_gone(
        mut self,
        control: mpsc::Receiver<Control>,
        sink: impl Sink + Send,
    ) -> Result<Exit, ProcessError> {
        let mut scratch = vec![0_u8; CHUNK];
        let (mut control, mut sink) = (Some(control), Some(sink));
        let mut state = State::default();
        let mut system = tokio::task::spawn_blocking(|| System::new().ok())
            .await
            .ok()
            .flatten();
        let ended = self.process.ended();
        tokio::pin!(ended);
        loop {
            if state.ended
                && let Some(code) = state.exited
            {
                let rest = self.title.rest();
                if !rest.is_empty() {
                    hand_on(&mut sink, &rest).await;
                }
                return Ok(exit(code));
            }
            let (deadline, settle) = (state.deadline, state.settle);
            tokio::select! {
                code = &mut ended, if state.exited.is_none() => {
                    let code = code.map_err(|source| ProcessError::Wait {
                        program: self.program.clone(),
                        source,
                    })?;
                    state.exited = Some(code);
                    // What it left in its job goes with it, and what was printed is read until
                    // the console's output ends or the grace.
                    drop(self.job.terminate());
                    self.console.close();
                    state.deadline = Instant::now().checked_add(STOP_GRACE);
                }
                ready = self.console.output().readable(), if !state.ended => {
                    let filled = if ready.is_ok() {
                        self.read_ready(&mut scratch, &mut state)
                    } else {
                        state.ended = true;
                        0
                    };
                    let read = scratch.get(..filled).unwrap_or_default();
                    let chunk = self.title.fold(read);
                    if !chunk.is_empty() && !hand_on(&mut sink, &chunk).await {
                        self.hang_up(&mut state);
                    }
                    if filled > 0 && state.settle.is_none() {
                        state.settle = Instant::now().checked_add(SETTLE);
                    }
                }
                ready = self.console.input().writable(), if !state.pending.is_empty() && !state.ended => {
                    self.write_ready(ready.is_ok(), &mut state.pending);
                }
                message = recv(&mut control), if control.is_some() => {
                    self.control(message, &mut state);
                    if control.is_none() {
                        self.hang_up(&mut state);
                    }
                }
                () = sleep_until(settle), if settle.is_some() => {
                    state.settle = None;
                    if !self.look(&mut sink, &mut state, &mut system).await {
                        self.hang_up(&mut state);
                    }
                }
                () = sleep_until(deadline), if deadline.is_some() => {
                    state.deadline = None;
                    if state.exited.is_none() {
                        drop(self.job.terminate());
                    } else {
                        state.ended = true;
                    }
                }
            }
        }
    }

    /// Reads which process is in front, and tells the sink when it is another.
    async fn look(
        &self,
        sink: &mut Option<impl Sink>,
        state: &mut State,
        system: &mut Option<System>,
    ) -> bool {
        if state.exited.is_some() || state.closing {
            return true;
        }
        let leader = self.process.id();
        let mut taken = system.take();
        let Some(now) = (match tokio::task::spawn_blocking(move || {
            let read =
                front::newest(&mut taken, leader).map(|pid| foreground::read(&mut taken, pid));
            (taken, read)
        })
        .await
        {
            Ok((returned, read)) => {
                *system = returned;
                read
            }
            Err(_) => None,
        }) else {
            return true;
        };
        if state.front.as_ref() == Some(&now) {
            return true;
        }
        state.front = Some(now.clone());
        let Some(taking) = sink else {
            return true;
        };
        if taking.foreground(now).await {
            return true;
        }
        *sink = None;
        false
    }

    /// One word of the owner's: typing kept to be written, a new size, a stop.
    fn control(&mut self, message: Option<Control>, state: &mut State) {
        match message {
            Some(Control::Input(bytes)) => {
                let room = PENDING.saturating_sub(state.pending.len());
                state.pending.extend(bytes.iter().take(room));
            }
            Some(Control::Resize(size)) => drop(self.console.resize(size.cols, size.rows)),
            Some(Control::Close) => self.hang_up(state),
            None => {}
        }
    }

    /// Reads what the output pipe holds into `scratch`, up to [`CHUNK`], until it would wait;
    /// its end is marked. Returns how many bytes were read.
    fn read_ready(&self, scratch: &mut [u8], state: &mut State) -> usize {
        let mut filled = 0;
        while let Some(room) = scratch.get_mut(filled..).filter(|room| !room.is_empty()) {
            match self.console.output().try_read(room) {
                Ok(0) => {
                    state.ended = true;
                    break;
                }
                Ok(read) => filled += read,
                Err(error) if error.kind() == io::ErrorKind::WouldBlock => break,
                Err(error) if error.kind() == io::ErrorKind::Interrupted => {}
                // The console closed its end, or a read that fails for good.
                Err(_) => {
                    state.ended = true;
                    break;
                }
            }
        }
        filled
    }

    /// Writes what is typed as far as the input pipe takes it; once the console is gone, what is
    /// left of it is dropped.
    fn write_ready(&self, ready: bool, pending: &mut Vec<u8>) {
        if !ready {
            pending.clear();
            return;
        }
        match self.console.input().try_write(pending) {
            Ok(written) => {
                pending.drain(..written.min(pending.len()));
            }
            Err(error)
                if matches!(
                    error.kind(),
                    io::ErrorKind::WouldBlock | io::ErrorKind::Interrupted
                ) => {}
            Err(_) => pending.clear(),
        }
    }

    /// Starts a stop once: the console closed (a close event to what runs in it); the job is
    /// ended at the grace's end.
    fn hang_up(&mut self, state: &mut State) {
        if state.closing || state.exited.is_some() {
            return;
        }
        state.closing = true;
        self.console.close();
        state.deadline = Instant::now().checked_add(STOP_GRACE);
    }
}

/// The owner's next word; none, and the channel is let go, once it closed.
async fn recv(control: &mut Option<mpsc::Receiver<Control>>) -> Option<Control> {
    let channel = control.as_mut()?;
    let message = channel.recv().await;
    if message.is_none() {
        *control = None;
    }
    message
}

/// Hands `chunk` on while the sink takes output; whether it still does.
async fn hand_on(sink: &mut Option<impl Sink>, chunk: &[u8]) -> bool {
    let Some(taking) = sink else {
        return true;
    };
    if taking.output(chunk.to_vec()).await {
        return true;
    }
    *sink = None;
    false
}

/// Waits for the one due moment; never called without one.
async fn sleep_until(deadline: Option<Instant>) {
    match deadline {
        Some(at) => tokio::time::sleep_until(at).await,
        None => std::future::pending().await,
    }
}

const _: () = assert!(PENDING >= CHUNK);
