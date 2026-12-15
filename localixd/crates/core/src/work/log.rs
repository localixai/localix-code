//! The work's changes, numbered: `<epoch>:<seq>`, the epoch random per daemon run, `seq`
//! counting every change the store kept since it started and every change of the grants. A list
//! carries the cursor it was read at and each `work/changed` the cursor it moves the work to, so
//! a client that comes back asks `work/since` for what it missed while the latest [`CHANGES_KEPT`]
//! cover it. A cursor of another run, ahead of this one, older than is kept, or from before the
//! grants changed is lost: the client forgets what it holds and reads the lists again, so a task
//! its device may no longer read never stays with it (S1). In memory only, gone with the daemon.

use std::collections::{BTreeSet, VecDeque};

use localixd_contracts::ext::work::WorkGone;
use localixd_contracts::ids::{ProjectId, WorkId};
use localixd_contracts::stream::{Cursor, Epoch};

/// How many of the work's latest changes are kept for a client that comes back.
pub const CHANGES_KEPT: usize = 1_000;

/// One numbered change.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Mark {
    /// A task the store kept, in its project's root.
    Task { id: WorkId, root: String },
    /// A task the store deleted.
    Gone(WorkGone),
    /// A project whose limit the store kept, in its root.
    Project { id: ProjectId, root: String },
    /// The grants changed: what a device may read before it says nothing after.
    Grants,
}

/// A task as `since` gives it: changed (read it as it is now) or gone.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Since {
    /// Changed after the cursor; it is in the book.
    Task(WorkId),
    /// Deleted after the cursor.
    Gone(WorkGone),
    /// A project whose limit changed after the cursor; it is in the book.
    Project(ProjectId),
}

/// The numbered changes of one run.
#[derive(Debug, Clone)]
pub(crate) struct Log {
    epoch: Epoch,
    last: u64,
    kept: VecDeque<(u64, Mark)>,
}

impl Log {
    /// No change yet, in the run `epoch`.
    pub(crate) fn new(epoch: Epoch) -> Self {
        Self {
            epoch,
            last: 0,
            kept: VecDeque::with_capacity(64),
        }
    }

    /// The work's place now; past [`Cursor::MOST_SEQ`] changes (never in one run) it stays there.
    pub(crate) fn cursor(&self) -> Cursor {
        let at = |seq| Cursor::new(self.epoch.clone(), seq);
        at(self.last.min(Cursor::MOST_SEQ))
            .or_else(|| at(0))
            .unwrap_or_else(|| self.cursor())
    }

    fn add(&mut self, mark: Mark) -> Cursor {
        self.last = self.last.saturating_add(1);
        self.kept.push_back((self.last, mark));
        if self.kept.len() > CHANGES_KEPT {
            self.kept.pop_front();
        }
        self.cursor()
    }

    /// Numbers a task the store kept; its `work/changed` carries the cursor answered.
    pub(crate) fn task(&mut self, id: WorkId, root: String) -> Cursor {
        self.add(Mark::Task { id, root })
    }

    /// Numbers a task the store deleted; its `work/deleted` carries the cursor answered.
    pub(crate) fn gone(&mut self, gone: WorkGone) -> Cursor {
        self.add(Mark::Gone(gone))
    }

    /// Numbers a project's limit the store kept; its `work/projectChanged` carries the cursor.
    pub(crate) fn project(&mut self, id: ProjectId, root: String) -> Cursor {
        self.add(Mark::Project { id, root })
    }

    /// Numbers a change of the grants: every cursor before it is lost.
    pub(crate) fn grants(&mut self) {
        self.add(Mark::Grants);
    }

    /// The tasks changed or deleted, and the projects changed, after `cursor` in a root `may` lets the asker read, each once
    /// as it last changed, the least recently changed first; none when the cursor is lost.
    pub(crate) fn since(&self, cursor: &Cursor, may: impl Fn(&str) -> bool) -> Option<Vec<Since>> {
        let oldest = (self.kept.front()).map_or(self.last.saturating_add(1), |(seq, _)| *seq);
        let lost = cursor.epoch() != &self.epoch
            || cursor.seq() > self.last
            || cursor.seq().saturating_add(1) < oldest;
        if lost {
            return None;
        }
        let mut seen = BTreeSet::new();
        let mut projects = BTreeSet::new();
        let mut latest = Vec::new();
        for (seq, mark) in self.kept.iter().rev() {
            if *seq <= cursor.seq() {
                break;
            }
            match mark {
                Mark::Grants => return None,
                Mark::Task { id, root } => {
                    if seen.insert(id) && may(root) {
                        latest.push(Since::Task(id.clone()));
                    }
                }
                Mark::Gone(gone) => {
                    if seen.insert(&gone.work_id) && may(gone.root.as_str()) {
                        latest.push(Since::Gone(gone.clone()));
                    }
                }
                Mark::Project { id, root } => {
                    if projects.insert(id) && may(root) {
                        latest.push(Since::Project(id.clone()));
                    }
                }
            }
        }
        latest.reverse();
        Some(latest)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sessions::epoch_of;

    fn task(n: u8) -> WorkId {
        WorkId::new(format!("w-{n}"))
    }

    #[test]
    fn a_cursor_is_given_each_task_once_as_it_last_changed_in_roots_it_may_read() {
        let mut log = Log::new(epoch_of(1, 2));
        let start = log.cursor();
        log.task(task(1), "/a".into());
        log.task(task(2), "/b".into());
        log.task(task(1), "/a".into());
        let readable = log.since(&start, |root| root == "/a");
        assert_eq!(readable, Some(vec![Since::Task(task(1))]));
        let both = Some(vec![Since::Task(task(2)), Since::Task(task(1))]);
        assert_eq!(log.since(&start, |_| true), both);
        assert_eq!(log.since(&log.cursor(), |_| true), Some(Vec::new()));
    }

    #[test]
    fn a_cursor_of_another_run_ahead_too_old_or_before_new_grants_is_lost() {
        let mut log = Log::new(epoch_of(1, 2));
        let start = log.cursor();
        let other = Log::new(epoch_of(3, 4)).cursor();
        assert_eq!(log.since(&other, |_| true), None, "another run");
        log.task(task(1), "/a".into());
        let ahead = Cursor::new(epoch_of(1, 2), 5).unwrap();
        assert_eq!(log.since(&ahead, |_| true), None, "ahead of this run");
        let before = log.cursor();
        log.grants();
        assert_eq!(
            log.since(&before, |_| true),
            None,
            "the grants changed after it"
        );
        assert_eq!(log.since(&log.cursor(), |_| true), Some(Vec::new()));
        for n in 0..=CHANGES_KEPT {
            log.task(task(u8::try_from(n % 200).unwrap()), "/a".into());
        }
        assert_eq!(log.since(&start, |_| true), None, "older than is kept");
    }
}
