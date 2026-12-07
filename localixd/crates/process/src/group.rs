//! A child's tree: every child starts at the root of a tree of its own (`os::ProcessTree`), so it
//! is stopped with everything it started, however deep (S3, S6); and a tree still armed when its
//! owner goes is killed then, so nothing outlives what owned it. The stop itself is the same on
//! every system: asked to end, then ended at the grace's end.

use std::future::Future;
use std::io;
use std::process::ExitStatus;
use std::time::Duration;

use tokio::process::Child;
use tokio::time::{Instant, timeout_at};

use crate::os::{ProcessTree as _, Tree};

/// How long a tree has between being asked to end and being ended.
pub const STOP_GRACE: Duration = Duration::from_secs(3);

/// A child's tree, killed on drop while armed.
#[derive(Debug)]
pub(crate) struct Group {
    tree: Tree,
    armed: bool,
}

impl Group {
    /// The tree `child` roots; none once the child was reaped.
    pub(crate) fn of(child: &Child) -> Option<Self> {
        Some(Self {
            tree: Tree::of(child)?,
            armed: true,
        })
    }

    /// The tree whose id is `id`, which this process did not start (one an earlier run left):
    /// never armed, as nothing here owns it.
    pub(crate) fn left(id: u32) -> Option<Self> {
        Some(Self {
            tree: Tree::left(id)?,
            armed: false,
        })
    }

    /// The system's tree, for what only one system's terminal does with it.
    pub(crate) const fn tree(&self) -> &Tree {
        &self.tree
    }

    /// Ends every member now; whether any was there.
    pub(crate) fn kill(&self) -> bool {
        self.tree.kill()
    }

    /// Whether any member is still there.
    pub(crate) fn alive(&self) -> bool {
        self.tree.alive()
    }

    /// Leaves the tree as it is from now on: its leader ended and nothing must outlive less.
    pub(crate) fn disarm(&mut self) {
        self.armed = false;
    }

    /// Stops the tree: every member asked to end, then whatever is left ended as soon as the
    /// leader has ended or the grace is over, whichever is first; with no grace, ended at once.
    /// Answers the leader's end when it came within the grace. Safe after the tree ended.
    pub(crate) async fn stop(
        &mut self,
        leader: impl Future<Output = io::Result<ExitStatus>>,
        grace: Duration,
    ) -> Option<ExitStatus> {
        self.armed = false;
        if grace.is_zero() {
            self.kill();
            return None;
        }
        if !self.tree.terminate() {
            return None;
        }
        // One deadline at a known moment (E5): the end of the grace.
        let until = Instant::now()
            .checked_add(grace)
            .unwrap_or_else(Instant::now);
        let ended = timeout_at(until, leader).await.ok().and_then(Result::ok);
        // The leader has ended or the grace is over: whatever is left is ended now. Members were
        // asked with the leader, and one still there may only be dying; waiting on would be a
        // wait that no event ends (E5), the whole grace for a process gone a moment later.
        if self.alive() {
            self.kill();
        }
        ended
    }
}

impl Drop for Group {
    /// The owner went without stopping it (dropped, cancelled, panicked, its runtime shut
    /// down): every member is killed now, as nothing can be awaited here.
    fn drop(&mut self) {
        if self.armed {
            self.kill();
        }
    }
}
