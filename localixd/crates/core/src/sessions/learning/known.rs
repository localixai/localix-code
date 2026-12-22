//! Which harnesses are known and which is learned next: what a harness was when its options were
//! learned (its version, and the build of the files it runs) against what it is now.

use localixd_contracts::ext::harnesses::HarnessStateKind;
use localixd_contracts::ids::HarnessId;
use localixd_contracts::store::Launched;

use super::Learning;
use crate::harnesses::{HarnessEntry, Pool};

/// Which harness it was: the version found of it, and the build of the files it runs.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(in crate::sessions) struct Built {
    pub(in crate::sessions) version: Option<String>,
    pub(in crate::sessions) build: Option<String>,
}

impl Built {
    /// `entry` as a check of the machine found it.
    pub(super) fn of(entry: &HarnessEntry) -> Self {
        Self {
            version: entry.checked.found.clone(),
            build: entry.checked.build.clone(),
        }
    }

    /// Whether `now` is what this was. A version not known yet (one a check could not read, said
    /// only by the harness's `initialize`) is taken as the one known.
    fn is(&self, now: &Self) -> bool {
        self.build == now.build && (now.version.is_none() || self.version == now.version)
    }
}

/// `entry` as it is launched now.
pub(super) fn launched(entry: &HarnessEntry) -> Launched {
    Launched {
        version: entry.checked.found.clone(),
        argv: (entry.launch.as_ref()).map_or_else(Vec::new, |launch| launch.argv.clone()),
        build: entry.checked.build.clone(),
    }
}

impl Learning {
    /// Whether `entry` needs no learning: its options known for what it is now, or its trial
    /// failed at its command and build now.
    fn known(&self, entry: &HarnessEntry) -> bool {
        let now = Built::of(entry);
        let learned = (self.at.get(&entry.summary.id)).is_some_and(|at| at.is(&now));
        learned || self.failed(entry)
    }

    /// Whether `entry`'s trial taught nothing at its launch now.
    pub(in crate::sessions) fn failed(&self, entry: &HarnessEntry) -> bool {
        let now = launched(entry);
        (self.unlearned.get(&entry.summary.id)).is_some_and(|kept| {
            let was = Built {
                version: kept.version.clone(),
                build: kept.build.clone(),
            };
            kept.argv == now.argv && was.is(&Built::of(entry))
        })
    }

    /// What `harness` was found not to say may be said now (it signed in): it is asked again.
    pub(in crate::sessions) fn forgive(&mut self, harness: &HarnessId) {
        self.unlearned.remove(harness);
        self.tried.remove(harness);
    }

    /// The next harness to learn: one that can run here and is not asked now; first those wanted
    /// again (`fresh.rs`), one whose process is ready before one to start, then one needing it
    /// and not tried as it is now this run. One whose process is of an older build waits for
    /// that to end (`harnesses/superseded.rs`).
    pub(super) fn next(&self, pool: &Pool) -> Option<(HarnessId, Built)> {
        let can: Vec<&HarnessEntry> = (pool.entries().iter())
            .filter(|entry| entry.launch.is_some())
            .filter(|entry| {
                matches!(
                    entry.summary.state.get(),
                    Some(HarnessStateKind::Ready | HarnessStateKind::Outdated)
                )
            })
            .filter(|entry| !self.now.contains_key(&entry.summary.id))
            .filter(|entry| !pool.is_superseded(&entry.summary.id))
            .collect();
        let wanted = || (can.iter()).filter(|entry| self.wanted.contains(&entry.summary.id));
        wanted()
            .find(|entry| pool.ready(&entry.summary.id))
            .or_else(|| wanted().next())
            .or_else(|| {
                (can.iter())
                    .filter(|entry| !self.known(entry))
                    .find(|entry| self.tried.get(&entry.summary.id) != Some(&Built::of(entry)))
            })
            .map(|entry| (entry.summary.id.clone(), Built::of(entry)))
    }
}
