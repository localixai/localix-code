//! What a terminal's program says it is doing (OSC 7501, the program status protocol), kept as
//! the protocol asks: one record per id (the program's own has none, `a/b` is a part of `a`), a
//! report replacing its record whole, a clear taking a record and every part of it; working and
//! blocked records go at the shell's next prompt and when the program ends, done and error ones
//! once the person has seen them (typed, or the view gained the keyboard). At most [`RECORDS`],
//! the one told longest ago going first (S6). The words are the program's, already plain and
//! bounded by the engine (`vt::words`).

use std::collections::BTreeMap;

use localixd_contracts::ext::terminal_events::{
    Progress, TerminalStatus, TerminalStatusNeeds, TerminalStatusState,
};
use localixd_contracts::wire::Open;
use localixd_vt::{Needs, Status, StatusState};

/// The most records a terminal keeps: the protocol asks for at least 64.
pub(super) const RECORDS: usize = 64;

/// A terminal's records, by id, each with the number of the report that made it.
#[derive(Debug, Default)]
pub(super) struct Records {
    kept: BTreeMap<String, (Status, u64)>,
    told: u64,
}

impl Records {
    /// A report heard; whether the records changed.
    pub(super) fn report(&mut self, status: Status) -> bool {
        if status.state == StatusState::Clear {
            let id = status.id;
            let under = format!("{id}/");
            let before = self.kept.len();
            self.kept
                .retain(|kept, _| !(id.is_empty() || *kept == id || kept.starts_with(&under)));
            return self.kept.len() != before;
        }
        if self
            .kept
            .get(&status.id)
            .is_some_and(|(kept, _)| *kept == status)
        {
            return false;
        }
        self.told = self.told.saturating_add(1);
        self.kept.insert(status.id.clone(), (status, self.told));
        while self.kept.len() > RECORDS {
            let oldest = (self.kept.iter())
                .min_by_key(|(_, (_, told))| *told)
                .map(|(id, _)| id.clone());
            let Some(oldest) = oldest else { break };
            self.kept.remove(&oldest);
        }
        true
    }

    /// The records in these states go; whether any did.
    fn drop_states(&mut self, states: &[StatusState]) -> bool {
        let before = self.kept.len();
        self.kept
            .retain(|_, (status, _)| !states.contains(&status.state));
        self.kept.len() != before
    }

    /// The shell shows its prompt, or the program ended: what was at work or waiting is over.
    pub(super) fn over(&mut self) -> bool {
        self.drop_states(&[StatusState::Working, StatusState::Blocked])
    }

    /// The person has seen the terminal: what was done or failed is read.
    pub(super) fn seen(&mut self) -> bool {
        self.drop_states(&[StatusState::Done, StatusState::Error])
    }

    /// Every record goes (a full reset); whether there were any.
    pub(super) fn clear(&mut self) -> bool {
        let had = !self.kept.is_empty();
        self.kept.clear();
        had
    }

    /// Whether none is kept.
    pub(super) fn is_empty(&self) -> bool {
        self.kept.is_empty()
    }

    /// Every record as the wire says it, the program's own first, each part after its parent; a
    /// record without an app takes its nearest parent's.
    pub(super) fn wire(&self) -> Vec<TerminalStatus> {
        (self.kept.values())
            .map(|(status, _)| TerminalStatus {
                id: some(&status.id),
                state: Open::Known(state(status.state)),
                needs: status.needs.map(|needs| Open::Known(needs_of(needs))),
                progress: (status.progress).and_then(|at| Progress::new(u64::from(at)).ok()),
                app: some(self.app_of(status)),
                title: some(&status.title),
                message: some(&status.message),
            })
            .collect()
    }

    /// The app of `status`, else of its nearest parent that has one.
    fn app_of<'a>(&'a self, status: &'a Status) -> &'a str {
        let mut id = status.id.as_str();
        let mut app = status.app.as_str();
        while app.is_empty() && !id.is_empty() {
            id = id.rsplit_once('/').map_or("", |(parent, _)| parent);
            app = self
                .kept
                .get(id)
                .map_or("", |(parent, _)| parent.app.as_str());
        }
        app
    }
}

/// `text`, unless empty.
fn some(text: &str) -> Option<String> {
    (!text.is_empty()).then(|| text.to_owned())
}

/// A state as the wire says it; a clear is never kept, so never said.
fn state(state: StatusState) -> TerminalStatusState {
    match state {
        StatusState::Idle | StatusState::Clear => TerminalStatusState::Idle,
        StatusState::Working => TerminalStatusState::Working,
        StatusState::Done => TerminalStatusState::Done,
        StatusState::Blocked => TerminalStatusState::Blocked,
        StatusState::Error => TerminalStatusState::Error,
    }
}

/// What a blocked program needs, as the wire says it.
fn needs_of(needs: Needs) -> TerminalStatusNeeds {
    match needs {
        Needs::Permission => TerminalStatusNeeds::Permission,
        Needs::Question => TerminalStatusNeeds::Question,
        Needs::Auth => TerminalStatusNeeds::Auth,
    }
}
