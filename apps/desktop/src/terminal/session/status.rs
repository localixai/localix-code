//! What a session's program says of its state (`terminal/status.rs`), on the session's side: each
//! set the daemon tells read into records, whoever listens told of each change, the lines read and
//! their news told once until read, and what is done or failed let go of as the person types.

use std::sync::Arc;

use super::super::daemon::wire::types::TerminalStatus;
use super::super::status::{Asks, Doing, Status};
use super::{Session, Shared};

impl Session {
    /// What the program says of its state: its root record first, then its parts'. Plain words
    /// of the program's, for the person and no agent; read whole by the tests.
    #[cfg(test)]
    pub fn program_status(&self) -> Vec<Status> {
        self.shared.lock().records.rows()
    }

    /// The lines its records have for the person (`terminal/status/lines.rs`), read: what
    /// changes after is news again.
    pub fn status_lines(&self) -> Vec<Status> {
        self.shared.lock().records.read_lines()
    }

    /// Whether the lines changed since they were last read, told once until they are read
    /// again: a program that flips its state tells its reader once, at the reader's pace.
    pub fn status_news(&self) -> bool {
        self.shared.lock().records.news()
    }

    /// The record that wants the person most, if there is one.
    pub fn most_urgent_status(&self) -> Option<Status> {
        self.shared.lock().records.most_urgent()
    }

    /// `heard` each time what the program says of its state changes.
    pub fn on_status(&self, heard: impl Fn() + Send + Sync + 'static) {
        let mut state = self.shared.lock();
        state.on_status = Some(Arc::new(heard));
        state.statused = state.records.changes();
    }
}

/// Whoever listens told that the records changed, once for each change seen.
pub(super) fn statused(shared: &Shared) {
    let heard = {
        let mut state = shared.lock();
        let now = state.records.changes();
        if now == state.statused {
            return;
        }
        state.statused = now;
        state.on_status.clone()
    };
    if let Some(heard) = heard {
        heard();
    }
}

/// One record as the daemon tells it, as this viewer keeps it. A state this client does not
/// know is read as at rest; what a blocked program needs, when it is not said or not known, as
/// nothing named: it waits for the person all the same.
pub(super) fn of(told: &TerminalStatus) -> Status {
    let state = match told.state.as_str() {
        "working" => Doing::Working,
        "done" => Doing::Done,
        "error" => Doing::Error,
        "blocked" => Doing::Blocked,
        _ => Doing::Idle,
    };
    let asks = match (state, told.needs.as_deref()) {
        (Doing::Blocked, Some("permission")) => Some(Asks::Permission),
        (Doing::Blocked, Some("question")) => Some(Asks::Question),
        (Doing::Blocked, Some("auth")) => Some(Asks::Auth),
        _ => None,
    };
    let progress = (told.progress.as_ref())
        .and_then(|progress| progress.as_u64())
        .map(|progress| u8::try_from(progress.min(100)).unwrap_or(100));
    Status {
        id: told.id.clone().unwrap_or_default(),
        state,
        asks,
        app: told.app.clone(),
        title: told.title.clone(),
        msg: told.message.clone(),
        progress,
        changed: 0,
        round: 0,
    }
}

#[cfg(test)]
#[path = "status_tests.rs"]
mod tests;
