//! Where each server of this phone is while the app runs, and the one place its state moves: the
//! run of its steps (an install, an update, a start), its running `localixd serve`, and a person's
//! Stop and Remove, which may come at any moment of either. Pure but for the server's folder; the
//! threads and the processes are the runner's ([`super::run`]) and the callers'.
//!
//! - One run at a time takes a server's steps. Stop asks it to end: a step that makes the server
//!   is cut where its work can be taken again, a program in the system ends first, and what was taken stays marked, so the next start goes on from there.
//! - The server has stopped once both its run and its serve have ended; only then is what was to
//!   follow done, be it asked before the stop or while it lasts.
//! - Remove asks the run to end at once and waits for it before the folder is deleted. A run that
//!   takes longer deletes the folder again as it ends, so nothing it made stays.

use std::collections::HashMap;
use std::io;
use std::sync::{Condvar, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use serde::Serialize;

use super::plan::Step;
use super::progress::{Job, StepState};
use super::servers::Shelf;

mod after;
mod service;

pub use after::After;
pub use service::Words;

/// Where a server is.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Phase {
    /// Not running.
    #[default]
    Stopped,
    /// Its steps are being taken.
    Installing,
    /// `localixd serve` is starting.
    Starting,
    /// Listening on its port.
    Running,
    /// Asked to end.
    Stopping,
    /// A step or the server failed; `why` says how.
    Failed,
}

/// How a serve ended.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Bye {
    /// Whether it ended on purpose: its exit was a success.
    pub clean: bool,
    /// The last line it wrote.
    pub last: String,
}

/// Why a step failed, as a person reads it: a phone with no room left is told so, whichever step
/// found it; any other failure is in its own words.
fn why_of(error: &io::Error) -> String {
    if error.kind() == io::ErrorKind::StorageFull {
        "There is no room left on this phone.".to_owned()
    } else {
        error.to_string()
    }
}

/// One run of a server's steps.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Run {
    /// The server's id.
    pub id: String,
    turn: u64,
}

/// How a run ended.
#[derive(Debug)]
pub enum End {
    /// Every step was taken.
    Done,
    /// It was asked to end.
    Halted,
    /// A step failed.
    Failed(Step, io::Error),
}

/// Takes the steps of `plan` in order until one fails or the run is asked to end; a step that
/// ends badly after that was cut, and did not fail.
pub fn walk(
    plan: Vec<Step>,
    halted: &dyn Fn() -> bool,
    take: &mut dyn FnMut(Step) -> io::Result<()>,
) -> End {
    for step in plan {
        if halted() {
            return End::Halted;
        }
        if let Err(error) = take(step) {
            return if halted() {
                End::Halted
            } else {
                End::Failed(step, error)
            };
        }
    }
    End::Done
}

/// What lives with the app's process for one server.
#[derive(Debug, Default)]
pub struct Live {
    /// Where it is.
    pub phase: Phase,
    /// Its install, while one runs or after one failed.
    pub job: Option<Job>,
    /// The running serve's process group.
    pub pid: Option<u32>,
    /// Why it failed.
    pub why: Option<String>,
    /// What to do once the running serve has ended.
    pub then: Option<After>,
    /// The program a step runs in the system now: its process group.
    program: Option<u32>,
    /// The current run; an earlier one still finishing changes nothing of the server's.
    turn: u64,
    /// Whether the current run has steps left to take.
    stepping: bool,
    /// The runs whose thread has not ended.
    threads: u32,
    /// Whether a person removed it.
    removed: bool,
    /// Whether its folder was deleted while a run was still at it.
    cleared: bool,
    /// Whether what follows its end is being done: it is not at rest yet.
    following: bool,
}

impl Live {
    fn begin(&mut self, plan: &[Step]) -> Option<u64> {
        if self.removed || self.stepping || self.phase == Phase::Stopping {
            return None;
        }
        self.phase = Phase::Installing;
        self.why = None;
        self.job = Some(Job::new(plan));
        self.turn += 1;
        self.stepping = true;
        self.following = false;
        self.threads += 1;
        Some(self.turn)
    }

    /// Asks the server to end, whatever it is at; what was to follow is dropped. The serve to
    /// stop, when one runs.
    pub fn stop(&mut self) -> Option<u32> {
        self.then = None;
        self.phase = Phase::Stopping;
        self.rest();
        self.pid
    }

    /// Asks a running serve to end, `then` to follow; the serve to stop, none when none runs.
    pub fn stop_then(&mut self, then: After) -> Option<u32> {
        let pid = self.pid?;
        self.phase = Phase::Stopping;
        self.follow_with(then);
        Some(pid)
    }

    /// Asks all of the server to end, for good; the process groups to stop.
    fn remove(&mut self) -> Vec<u32> {
        self.removed = true;
        let serve = self.stop();
        serve.into_iter().chain(self.program).collect()
    }

    /// Where it is, as a person is told: one that ends only to start again is starting, so the
    /// window on it stays through a restart nobody asked to stop for.
    pub fn shown(&self) -> Phase {
        let again = self.following || self.then == Some(After::Start);
        match self.phase {
            Phase::Stopping | Phase::Stopped if again => Phase::Starting,
            phase => phase,
        }
    }

    /// Whether `run` is to take no further step.
    pub fn halted(&self, run: &Run) -> bool {
        self.removed || self.turn != run.turn || self.phase == Phase::Stopping
    }

    /// A step of `run` runs the program of process group `pid`, or none any more; false when the
    /// server was removed, and the program is to be stopped.
    pub fn program(&mut self, run: &Run, pid: Option<u32>) -> bool {
        if self.turn == run.turn {
            self.program = pid;
        }
        !self.removed
    }

    /// Where a step of `run` stands now.
    pub fn step(&mut self, run: &Run, step: Step, state: StepState) {
        if self.turn == run.turn
            && let Some(job) = self.job.as_mut()
        {
            job.set(step, state);
        }
    }

    /// `run` is about to start the serve; false when it was asked to end.
    pub fn starting(&mut self, run: &Run) -> bool {
        let go = !self.halted(run);
        if go {
            self.phase = Phase::Starting;
        }
        go
    }

    /// `run` started the serve of process group `pid`; false when it was asked to end meanwhile,
    /// and the serve is to be stopped.
    pub fn serving(&mut self, run: &Run, pid: u32) -> bool {
        self.pid = Some(pid);
        !self.halted(run)
    }

    /// The serve `run` started listens; false when it was asked to end meanwhile.
    pub fn listening(&mut self, run: &Run) -> bool {
        let go = !self.halted(run);
        if go {
            self.phase = Phase::Running;
            self.stepping = false;
        }
        go
    }

    /// The serve `pid` is over for the run that started it, which ends next: a later start must not
    /// take it for one running.
    pub fn gave_up(&mut self, pid: u32) {
        if self.pid == Some(pid) {
            self.pid = None;
        }
    }

    /// The serve of process group `pid` ended as `bye` says; what follows. One that ended on purpose
    /// with nobody asking (localixd retires once its own program was replaced) is started again.
    /// The end of a serve that is no longer the server's (one a start already gave up on) changes
    /// nothing.
    pub fn ended(&mut self, pid: u32, bye: &Bye) -> Option<After> {
        if self.pid != Some(pid) {
            return None;
        }
        self.pid = None;
        let then = match self.phase {
            Phase::Stopping => return self.rest(),
            // The run under way starts it again.
            Phase::Installing | Phase::Starting => {
                self.then = None;
                return None;
            }
            Phase::Running => {
                if bye.clean {
                    self.follow_with(After::Start);
                }
                self.next()
            }
            Phase::Stopped | Phase::Failed => self.next(),
        };
        if self.phase == Phase::Running {
            if then.is_some() {
                self.phase = Phase::Stopped;
            } else {
                self.phase = Phase::Failed;
                self.why = Some(format!("localixd ended: {}", bye.last));
            }
        }
        then
    }

    fn end(&mut self, run: &Run, end: End) -> Option<After> {
        self.threads = self.threads.saturating_sub(1);
        if self.turn != run.turn {
            return None;
        }
        self.stepping = false;
        self.program = None;
        if let End::Failed(step, error) = end
            && self.phase != Phase::Stopping
        {
            let why = why_of(&error);
            self.step(run, step, StepState::Failed { why: why.clone() });
            self.phase = Phase::Failed;
            self.why = Some(why);
            return None;
        }
        self.job = None;
        match self.phase {
            Phase::Stopping => return self.rest(),
            // A plan with no start leaves it stopped.
            Phase::Installing => self.phase = Phase::Stopped,
            Phase::Stopped | Phase::Starting | Phase::Running | Phase::Failed => {}
        }
        None
    }

    /// A stopping server has stopped once nothing of it runs; what follows then.
    fn rest(&mut self) -> Option<After> {
        if self.stepping || self.pid.is_some() || self.following {
            return None;
        }
        self.phase = Phase::Stopped;
        self.next()
    }

    /// Whether nothing of the server runs: no run, no serve, and nothing that follows its end.
    fn still(&self) -> bool {
        self.threads == 0 && self.pid.is_none() && !self.following
    }
}

/// Every server's live state.
#[derive(Debug, Default)]
pub struct Fleet {
    live: Mutex<HashMap<String, Live>>,
    changed: Condvar,
}

impl Fleet {
    /// The live state, even after a thread that held it panicked.
    pub fn lock(&self) -> MutexGuard<'_, HashMap<String, Live>> {
        self.live.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// A run of `plan` begins for the server kept on `shelf`; none when the server was removed or
    /// is stopping, or another run is at its steps.
    pub fn begin(&self, shelf: &Shelf, id: &str, plan: &[Step]) -> Option<Run> {
        let mut live = self.lock();
        // Read under the lock: a removal lets go of the state only once the folder is deleted.
        shelf.read(id)?;
        let turn = live.entry(id.to_owned()).or_default().begin(plan)?;
        Some(Run {
            id: id.to_owned(),
            turn,
        })
    }

    /// Changes one server's state: what `change` gave and whether what the service says of the
    /// server moved; none when the server has no state, as after its removal.
    pub fn change<T>(&self, id: &str, change: impl FnOnce(&mut Live) -> T) -> Option<(T, bool)> {
        let mut live = self.lock();
        let entry = live.get_mut(id)?;
        let before = entry.keeps();
        let gave = change(entry);
        let moved = entry.keeps() != before;
        self.changed.notify_all();
        Some((gave, moved))
    }

    /// `run` ended: what follows, and whether what the service says of its server moved. When the
    /// server's folder was deleted while it was at it, what it made since is deleted too, while
    /// the run still counts as one that runs.
    pub fn end(&self, shelf: &Shelf, run: &Run, end: End) -> Option<(Option<After>, bool)> {
        let cleared = self.lock().get(&run.id).is_some_and(|live| live.cleared);
        if cleared {
            drop(shelf.remove(&run.id));
        }
        let ((then, late), moved) = self.change(&run.id, |live| {
            (live.end(run, end), live.cleared && !cleared)
        })?;
        if late {
            drop(shelf.remove(&run.id));
        }
        Some((then, moved))
    }

    /// Removes a server, first part: asks all of it to end; the process groups to stop.
    pub fn removing(&self, id: &str) -> Vec<u32> {
        let pids = self.lock().entry(id.to_owned()).or_default().remove();
        self.changed.notify_all();
        pids
    }

    /// Removes a server, second part: deletes its folder once nothing of it runs, waiting at most
    /// `limit`; how many bytes that freed. A failure leaves the server as one that is stopped, to
    /// be removed again.
    pub fn clear(&self, shelf: &Shelf, id: &str, limit: Duration) -> io::Result<u64> {
        let busy = |live: &mut HashMap<String, Live>| live.get(id).is_some_and(|l| !l.still());
        let (held, waited) = self
            .changed
            .wait_timeout_while(self.lock(), limit, busy)
            .unwrap_or_else(PoisonError::into_inner);
        drop(held);
        let late = waited.timed_out();
        let mut freed = shelf.remove(id);
        let mut live = self.lock();
        if late {
            if let Some(entry) = live.get_mut(id).filter(|entry| !entry.still()) {
                // The run is still at it: it deletes what it made since, or what stayed now.
                entry.cleared = true;
                return Ok(freed.unwrap_or(0));
            }
            // It ended since: what it made after the deletion goes too.
            freed = shelf.remove(id).map(|more| more + freed.unwrap_or(0));
        }
        live.remove(id);
        freed
    }
}

#[cfg(test)]
#[path = "live_tests.rs"]
mod tests;
