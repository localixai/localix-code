//! A process whose harness is another build since: its adapter or the agent it is pointed at was
//! upgraded while it ran, so it still offers and runs what the old one had. A check of the
//! machine finds it (`refresh.rs`), and it is let go as soon as nothing works in it: no request
//! in flight, no turn, question or opening. A session only watched and a spare do not keep it;
//! a session opens again in the new process on its next use (D6), as after any process's end.

use localixd_contracts::ids::HarnessId;

use super::{HarnessEntry, Phase, Pool};
use crate::world::{Dest, World};
use crate::{HarnessConn, Level, Log};

/// What a process was started from: its argv and its build.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(super) struct Started {
    argv: Vec<String>,
    build: Option<String>,
}

impl Started {
    /// What `entry` would be started from now.
    pub(super) fn of(entry: &HarnessEntry) -> Self {
        Self {
            argv: (entry.launch.as_ref()).map_or_else(Vec::new, |launch| launch.argv.clone()),
            build: entry.checked.build.clone(),
        }
    }

    /// Whether `now` is another build; one whose files were not read is taken as the same.
    fn replaced_by(&self, now: &Self) -> bool {
        let rebuilt = self.build.is_some() && now.build.is_some() && self.build != now.build;
        self.argv != now.argv || rebuilt
    }
}

impl Pool {
    /// The machine was checked: which processes run another build than their harness is now. A
    /// harness that cannot run now keeps its process, as there is none to put in its place.
    pub(super) fn note_superseded(&mut self) {
        let superseded = (self.running.values())
            .map(|running| running.conn)
            .filter(|conn| {
                let entry = (self.by_conn.get(conn)).and_then(|harness| self.entry(harness));
                let now = entry
                    .filter(|entry| entry.launch.is_some())
                    .map(Started::of);
                (self.launched.get(conn).zip(now)).is_some_and(|(was, now)| was.replaced_by(&now))
            })
            .collect();
        self.superseded = superseded;
    }

    /// Whether `harness`'s process runs a build its harness no longer is.
    pub(crate) fn is_superseded(&self, harness: &HarnessId) -> bool {
        (self.running.get(harness)).is_some_and(|running| self.superseded.contains(&running.conn))
    }

    /// The build `harness` answers from: its process's, else the one it would be started from.
    pub(crate) fn build_of(&self, harness: &HarnessId) -> Option<String> {
        let running = self.running.get(harness);
        let started = running.and_then(|running| self.launched.get(&running.conn));
        started.map_or_else(
            || self.entry(harness)?.checked.build.clone(),
            |started| started.build.clone(),
        )
    }
}

impl World {
    /// Lets each superseded process go that nothing works in; `works` says whether a session of
    /// a harness does. Whether any went.
    pub(crate) fn let_superseded_go(&mut self, works: impl Fn(&HarnessId) -> bool) -> bool {
        if self.pool.superseded.is_empty() {
            return false;
        }
        let asked =
            |conn: HarnessConn| (self.asks.values()).any(|ask| ask.to == Dest::Harness(conn));
        let free: Vec<HarnessId> = (self.pool.running.iter())
            .filter(|(_, running)| matches!(running.phase, Phase::Ready))
            .filter(|(_, running)| self.pool.superseded.contains(&running.conn))
            .filter(|(harness, running)| !asked(running.conn) && !works(harness))
            .map(|(harness, _)| harness.clone())
            .collect();
        for harness in &free {
            self.log(Log::new(Level::Info, "harness.replaced").with("harness", harness.as_str()));
            self.let_go(harness, &super::end::gone());
        }
        !free.is_empty()
    }
}
