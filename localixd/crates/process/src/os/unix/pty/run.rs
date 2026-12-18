//! A terminal's life, one task: its output read as the runtime says it is ready and handed on,
//! what is typed written as its end takes it, a new size, its stop, and its program's end, every
//! wake an event. The timers are one deadline at a time (E5): the grace between SIGHUP and
//! SIGKILL of a stop, then the bound on reading what a program left once its group is gone; and
//! one moment to read the process in front, [`SETTLE`] after output.
//!
//! The process in front (`front.rs`) changes as a shell gives the terminal to a command, just
//! after it echoed the line that started it, and back at its end, when it prints its prompt; a
//! command may print nothing, and a new one needs a moment to become itself (`exec`). So a read
//! of output arms one moment [`SETTLE`] later, unless one is armed, and then the group in front,
//! its leader's arguments and folder, and how the terminal takes typing (its echo and line modes:
//! a program asking for a password turns its echo off) are read, and the sink told when any is
//! another. The
//! moment is armed by output alone and never by itself: a terminal that prints nothing is not
//! looked at, and one that prints without end is read at most once a [`SETTLE`].

use std::io;
use std::os::fd::OwnedFd;
use std::process::ExitStatus;

use rustix::process::{Pid, Signal, kill_process, kill_process_group};
use sysinfo::System;
use tokio::io::unix::AsyncFdReadyGuard;
use tokio::sync::mpsc;
use tokio::time::Instant;

use super::{Terminal, front_group, master};
use crate::error::ProcessError;
use crate::group::STOP_GRACE;
use crate::program::Exit;
use crate::pty::front::{self, Foreground};
use crate::pty::{CHUNK, Control, SETTLE, Sink};

/// The most typed bytes kept for a program that does not read them (S6); what comes past it is
/// dropped, as a terminal whose program reads nothing loses what is typed.
const PENDING: usize = 1024 * 1024;

/// Where a terminal's life stands.
#[derive(Debug)]
struct State {
    /// How the program's leader ended, once it has.
    exited: Option<ExitStatus>,
    /// Its output has ended (nothing holds the other end any more), or stopped being read.
    ended: bool,
    /// The one due moment: SIGKILL after a stop's grace, or the end of reading after the exit.
    deadline: Option<Instant>,
    /// A stop was asked (SIGHUP sent).
    closing: bool,
    /// What is typed and not written yet.
    pending: Vec<u8>,
    /// The process in front as last told.
    front: Option<Foreground>,
    /// When the process in front is read: [`SETTLE`] after the first read of output since it
    /// was last read.
    settle: Option<Instant>,
}

impl Terminal {
    /// Runs until the program's group is gone and its output read: returns how the leader ended.
    /// `control` closed, or the sink saying nobody takes output, stops it as [`Control::Close`].
    ///
    /// # Errors
    /// [`ProcessError::Wait`] when waiting for the program fails; its group is killed then.
    pub(super) async fn run_until_gone(
        mut self,
        control: mpsc::Receiver<Control>,
        sink: impl Sink + Send,
    ) -> Result<Exit, ProcessError> {
        let mut scratch = vec![0_u8; CHUNK];
        // Each gone (`None`) once it said so: control closed, the sink taking nothing more.
        let (mut control, mut sink) = (Some(control), Some(sink));
        let mut state = State {
            exited: None,
            ended: false,
            deadline: None,
            closing: false,
            pending: Vec::new(),
            front: None,
            settle: None,
        };
        // None when the system cannot be read at all: the group in front is still told, bare.
        let mut system = tokio::task::spawn_blocking(|| System::new().ok())
            .await
            .ok()
            .flatten();
        loop {
            if state.ended
                && let Some(status) = state.exited
            {
                self.group.disarm();
                return Ok(Exit::from(status));
            }
            let (deadline, settle) = (state.deadline, state.settle);
            tokio::select! {
                status = self.child.wait(), if state.exited.is_none() => {
                    let status = status.map_err(|source| ProcessError::Wait {
                        program: self.program.clone(),
                        source,
                    })?;
                    state.exited = Some(status);
                    // What it left in its group goes with it, and what they printed is read
                    // until its end or the grace.
                    self.group.kill();
                    state.deadline = Instant::now().checked_add(STOP_GRACE);
                }
                ready = self.master.readable(), if !state.ended => {
                    let filled = if let Ok(mut ready) = ready {
                        read_ready(&mut ready, &mut scratch, &mut state)
                    } else {
                        state.ended = true;
                        0
                    };
                    let chunk = scratch.get(..filled).filter(|chunk| !chunk.is_empty());
                    if let Some(chunk) = chunk && !hand_on(&mut sink, chunk).await {
                        hang_up(self.leader, self.master.get_ref(), &mut state);
                    }
                    if filled > 0 && state.settle.is_none() {
                        state.settle = Instant::now().checked_add(SETTLE);
                    }
                }
                ready = self.master.writable(), if !state.pending.is_empty() && !state.ended => {
                    write_ready(ready, &mut state.pending);
                }
                message = recv(&mut control), if control.is_some() => {
                    self.control(message, &mut state);
                    // Its channel closed with that word: a stop, as `Close`.
                    if control.is_none() {
                        hang_up(self.leader, self.master.get_ref(), &mut state);
                    }
                }
                () = sleep_until(settle), if settle.is_some() => {
                    state.settle = None;
                    if !self.look(&mut sink, &mut state, &mut system).await {
                        hang_up(self.leader, self.master.get_ref(), &mut state);
                    }
                }
                () = sleep_until(deadline), if deadline.is_some() => {
                    state.deadline = None;
                    if state.exited.is_none() {
                        self.group.kill();
                        signal_front(self.leader, self.master.get_ref(), Signal::KILL);
                        signal_leader(self.leader, Signal::KILL);
                    } else {
                        state.ended = true;
                    }
                }
            }
        }
    }

    /// Reads which process is in front, and tells the sink when it is another (another group,
    /// or its leader's arguments or folder changed). Whether the sink still takes what it is
    /// told.
    async fn look(
        &self,
        sink: &mut Option<impl Sink>,
        state: &mut State,
        system: &mut Option<System>,
    ) -> bool {
        if state.exited.is_some() || state.closing {
            return true;
        }
        let Some(group) = front_group(self.master.get_ref()) else {
            return true;
        };
        let mut taken = system.take();
        let mut now = match tokio::task::spawn_blocking(move || {
            let read = front::read(&mut taken, group);
            (taken, read)
        })
        .await
        {
            Ok((returned, read)) => {
                *system = returned;
                read
            }
            Err(_) => return true,
        };
        now.typing = master::typing(self.master.get_ref());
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
    fn control(&self, message: Option<Control>, state: &mut State) {
        match message {
            Some(Control::Input(bytes)) => {
                let room = PENDING.saturating_sub(state.pending.len());
                state.pending.extend(bytes.iter().take(room));
            }
            // A terminal gone is resized to nothing: its end comes as its own event.
            Some(Control::Resize(size)) => drop(master::resize(self.master.get_ref(), size)),
            Some(Control::Close) => hang_up(self.leader, self.master.get_ref(), state),
            None => {}
        }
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

/// Hands `chunk` on while the sink takes output; whether it still does (once it said no, what
/// is read is dropped until the end).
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

/// Reads what the ready end holds into `scratch`, up to [`CHUNK`], until it would wait; the
/// output's end (nothing left holding the other end: 0, or EIO as Linux says it) is marked.
/// Returns how many bytes were read.
fn read_ready(
    ready: &mut AsyncFdReadyGuard<'_, OwnedFd>,
    scratch: &mut [u8],
    state: &mut State,
) -> usize {
    let mut filled = 0;
    while let Some(room) = scratch.get_mut(filled..).filter(|room| !room.is_empty()) {
        let read = ready
            .try_io(|end| rustix::io::read(end.get_ref(), &mut *room).map_err(io::Error::from));
        match read {
            Ok(Ok(0)) => {
                state.ended = true;
                break;
            }
            Ok(Ok(read)) => filled += read,
            Ok(Err(error)) if error.kind() == io::ErrorKind::Interrupted => {}
            // EIO once the other end closed, or a read that fails for good: either way nothing
            // more comes.
            Ok(Err(_)) => {
                state.ended = true;
                break;
            }
            // It would wait: the readiness is cleared and the next comes as an event.
            Err(_would_block) => break,
        }
    }
    filled
}

/// Writes what is typed as far as the ready end takes it; once the program is gone, what is
/// left of it is dropped.
fn write_ready(ready: io::Result<AsyncFdReadyGuard<'_, OwnedFd>>, pending: &mut Vec<u8>) {
    let Ok(mut ready) = ready else {
        pending.clear();
        return;
    };
    let written =
        ready.try_io(|end| rustix::io::write(end.get_ref(), pending).map_err(io::Error::from));
    match written {
        Ok(Ok(written)) => {
            pending.drain(..written.min(pending.len()));
        }
        Ok(Err(error)) if error.kind() == io::ErrorKind::Interrupted => {}
        Ok(Err(_)) => pending.clear(),
        Err(_would_block) => {}
    }
}

/// Starts a stop once: SIGHUP to the session leader's group, any distinct foreground job-control
/// group on the PTY, and the leader itself; SIGKILL follows at the grace's end (S3).
fn hang_up(leader: Option<Pid>, master: &OwnedFd, state: &mut State) {
    if state.closing || state.exited.is_some() {
        return;
    }
    state.closing = true;
    signal_group(leader, Signal::HUP);
    signal_front(leader, master, Signal::HUP);
    signal_leader(leader, Signal::HUP);
    state.deadline = Instant::now().checked_add(STOP_GRACE);
}

/// Signals the PTY's foreground process group when job control placed a child in a separate group.
fn signal_front(leader: Option<Pid>, master: &OwnedFd, signal: Signal) {
    if let Some(front) = front_group(master)
        .and_then(|pgid| i32::try_from(pgid).ok())
        .and_then(Pid::from_raw)
        && Some(front) != leader
    {
        let _gone = kill_process_group(front, signal);
    }
}

/// `signal` to the group the program leads, once it has taken its session (its id is the
/// leader's); before that there is no such group and only the leader is reached. Whether it
/// reached any member.
fn signal_group(leader: Option<Pid>, signal: Signal) -> bool {
    leader.is_some_and(|leader| kill_process_group(leader, signal).is_ok())
}

/// `signal` to the program's leader by its id, for the moment before it leads its own group;
/// whether it reached it (not: gone already, its end comes as its own event).
fn signal_leader(leader: Option<Pid>, signal: Signal) -> bool {
    leader.is_some_and(|leader| kill_process(leader, signal).is_ok())
}

/// Waits for the one due moment; never called without one (its branch is off then).
async fn sleep_until(deadline: Option<Instant>) {
    match deadline {
        Some(at) => tokio::time::sleep_until(at).await,
        None => std::future::pending().await,
    }
}

// Typing kept may be a whole chunk's worth.
const _: () = assert!(PENDING >= CHUNK);
