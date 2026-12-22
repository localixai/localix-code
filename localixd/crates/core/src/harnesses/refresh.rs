//! The harnesses checked against this machine again (`_ai.localix/harnesses/refresh`): each entry
//! found takes its new state, one no longer found is `missing` (not forgotten, as a client may hold
//! its id, unless the person took it away and none of its processes runs: `forget`), and one found speaking another ACP version stays so while it is started the same way.
//! A version its `initialize` said, where its command printed none, is kept while it is started
//! the same way. What changed is each harness's state and the version found.

use localixd_contracts::ext::harnesses::HarnessStateKind;
use localixd_contracts::ids::HarnessId;

use super::{HarnessEntry, Phase, Pool};

/// A harness's state and version found, as [`key`] tells them, kept past the entry.
type Checked = (Option<HarnessStateKind>, Option<String>);

/// What tells a harness's check from another: its state and the version found. The pool's
/// states are always ones it set (`None`, a state it does not know, is never one of them).
fn key(entry: &HarnessEntry) -> (Option<HarnessStateKind>, Option<&str>) {
    (entry.summary.state.get(), entry.checked.found.as_deref())
}

/// Whether the state is one a harness runs in; a state this build does not know is not.
const fn runs(state: Option<HarnessStateKind>) -> bool {
    matches!(
        state,
        Some(HarnessStateKind::Ready | HarnessStateKind::Outdated)
    )
}

impl Pool {
    /// Takes the harnesses `found` by a check of the machine; answers the ids whose state or
    /// version changed, a harness gone among them, in the order the pool lists them.
    pub(crate) fn update(&mut self, found: Vec<HarnessEntry>) -> Vec<HarnessId> {
        let before: Vec<(HarnessId, Checked)> = self
            .entries
            .iter()
            .map(|entry| {
                let (state, version) = key(entry);
                (
                    entry.summary.id.clone(),
                    (state, version.map(str::to_owned)),
                )
            })
            .collect();
        for known in self.changing() {
            let gone = found
                .iter()
                .all(|entry| entry.summary.id != known.summary.id);
            if gone && known.summary.state != HarnessStateKind::Missing {
                let command = known
                    .checked
                    .command
                    .clone()
                    .or_else(|| known.launch.as_ref()?.argv.first().cloned());
                known.summary.state = HarnessStateKind::Missing.into();
                known.checked.command = command;
                known.launch = None;
            }
        }
        for entry in found {
            let entry = self.kept(entry);
            match self.entry_mut(&entry.summary.id) {
                Some(known) => *known = entry,
                None => self.changing().push(entry),
            }
        }
        self.note_superseded();
        self.entries
            .iter()
            .filter(|entry| {
                let was = before.iter().find(|(id, _)| *id == entry.summary.id);
                was.is_none_or(|(_, (state, version))| (*state, version.as_deref()) != key(entry))
            })
            .map(|entry| entry.summary.id.clone())
            .collect()
    }

    /// Forgets `id` when a check no longer finds it (`missing`) and no process of it serves: the
    /// person took it away (`harnesses/remove`), so it is not kept as one gone. A process stopping
    /// or let go serves nothing (what was asked of it fails as it ends), so it keeps nothing: the
    /// daemon's own learning, stopped as the harness was taken away, is one. Whether it was.
    pub(crate) fn forget(&mut self, id: &HarnessId) -> bool {
        let gone = (self.entries.iter()).any(|entry| {
            entry.summary.id == *id && entry.summary.state == HarnessStateKind::Missing
        });
        let runs =
            (self.running.get(id)).is_some_and(|running| !matches!(running.phase, Phase::Stopping));
        if !gone || runs {
            return false;
        }
        self.changing().retain(|entry| entry.summary.id != *id);
        self.unsupported.remove(id);
        self.capabilities.remove(id);
        self.said.remove(id);
        self.auth.remove(id);
        self.exits.remove(id);
        if self.default.as_ref() == Some(id) {
            self.default = None;
        }
        true
    }

    /// `entry` as checked, still `unsupported` when it was found so and is started the same way,
    /// with the version its `initialize` said when its command printed none.
    fn kept(&mut self, mut entry: HarnessEntry) -> HarnessEntry {
        let argv = entry.launch.as_ref().map(|launch| &launch.argv);
        if let Some((started, version)) = self.said.get(&entry.summary.id) {
            if argv != Some(started) || entry.checked.found.is_some() {
                self.said.remove(&entry.summary.id);
            } else {
                entry.checked.found = Some(version.clone());
            }
        }
        let id = &entry.summary.id;
        let Some(argv) = self.unsupported.get(id) else {
            return entry;
        };
        if !runs(entry.summary.state.get()) {
            return entry;
        }
        let same = entry
            .launch
            .as_ref()
            .is_some_and(|launch| launch.argv == *argv);
        if same {
            entry.summary.state = HarnessStateKind::Unsupported.into();
        } else {
            self.unsupported.remove(id);
        }
        entry
    }
}
