//! Every read of the machine bounded and off the async threads (async-spawn-blocking): it runs
//! on tokio's blocking pool and is given up on at its deadline (the daemon's is
//! `localixd_files::bounded::READ_DEADLINE`, 2 s), so a path that never answers holds one
//! blocking thread and the call that waits on it, never the shell. Joining a read still in flight
//! instead of asking again is the caller's, with `localixd_files::bounded::Reads`.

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
