//! Every read of the machine bounded and off the async threads (async-spawn-blocking): it runs
//! on tokio's blocking pool and is given up on at its deadline (the daemon's is
//! `localixd_files::bounded::READ_DEADLINE`, 2 s), so a path that never answers holds the
//! call that waits on it and its blocking thread, never the shell. Reads are not joined: each ask of
//! a path still stuck holds a blocking thread of its own until the read ends.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use crate::Error;

/// Marks a blocking operation cancelled when its awaiting future times out or is dropped.
struct StopOnDrop(Arc<AtomicBool>);

impl Drop for StopOnDrop {
    fn drop(&mut self) {
        self.0.store(true, Ordering::Release);
    }
}

/// `read` run off the async threads, given up on after `deadline`: one timer for one known
/// moment (E5).
///
/// # Errors
/// What `read` failed with; [`Error::Late`] past the deadline; [`Error::Stopped`] when its
/// thread stopped first.
pub async fn bounded<T, F>(deadline: Duration, read: F) -> Result<T, Error>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, Error> + Send + 'static,
{
    bounded_stop(deadline, move |_stop| read()).await
}

/// Like [`bounded`], passing a stop flag that is set to `true` when `deadline` elapses or the
/// future is cancelled so long blocking loops (`tree::read`, `copy::copy_whole`) can exit promptly
/// (S6).
///
/// # Errors
/// What `read` failed with; [`Error::Late`] past the deadline; [`Error::Stopped`] when its
/// thread stopped first.
pub async fn bounded_stop<T, F>(deadline: Duration, read: F) -> Result<T, Error>
where
    T: Send + 'static,
    F: FnOnce(Arc<AtomicBool>) -> Result<T, Error> + Send + 'static,
{
    let stop = Arc::new(AtomicBool::new(false));
    let _guard = StopOnDrop(Arc::clone(&stop));
    match tokio::time::timeout(deadline, tokio::task::spawn_blocking(move || read(stop))).await {
        Err(_elapsed) => Err(Error::Late(deadline)),
        Ok(Err(stopped)) => Err(Error::Stopped(stopped)),
        Ok(Ok(answer)) => answer,
    }
}

/// A change run off the async threads and waited for until it has really ended, however late: past
/// `deadline`, or when the caller goes, its stop flag is set, and it ends when it may (S6). What
/// it changed is never told as over while it still runs.
///
/// # Errors
/// What `change` failed with; [`Error::Stopped`] when its thread stopped first.
pub async fn to_end<T, F>(deadline: Duration, change: F) -> Result<T, Error>
where
    T: Send + 'static,
    F: FnOnce(Arc<AtomicBool>) -> Result<T, Error> + Send + 'static,
{
    let stop = Arc::new(AtomicBool::new(false));
    let guard = StopOnDrop(Arc::clone(&stop));
    let mut change = tokio::task::spawn_blocking(move || change(stop));
    let ended = match tokio::time::timeout(deadline, &mut change).await {
        Ok(ended) => ended,
        Err(_elapsed) => {
            drop(guard);
            change.await
        }
    };
    ended.map_err(Error::Stopped)?
}
