//! The connection tasks `code-server` spawned, counted so a shutdown waits until each one has
//! finished: a task holds a `TrackedConn` for its life, and the last one to drop wakes the wait.

use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use tokio::sync::Notify;

/// Tracks spawned HTTP/WS connection tasks so shutdown waits until they finish.
#[derive(Default)]
pub(crate) struct ConnTracker {
    active: AtomicUsize,
    idle: Notify,
}

pub(crate) struct TrackedConn(Arc<ConnTracker>);

impl ConnTracker {
    pub(crate) fn enter(self: &Arc<Self>) -> TrackedConn {
        self.active.fetch_add(1, Ordering::AcqRel);
        TrackedConn(Arc::clone(self))
    }

    pub(crate) async fn wait_idle(&self) {
        loop {
            let notified = self.idle.notified();
            if self.active.load(Ordering::Acquire) == 0 {
                return;
            }
            notified.await;
        }
    }
}

impl Drop for TrackedConn {
    fn drop(&mut self) {
        if self.0.active.fetch_sub(1, Ordering::AcqRel) == 1 {
            self.0.idle.notify_waiters();
        }
    }
}
