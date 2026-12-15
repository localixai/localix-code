//! The one tokio runtime of the relay's cases: the real relay, its front and the cases' own
//! streams run on it, and a case's thread waits on it (`block_on`). Made on first use, shared by
//! every relay of the process, and kept to the process's end.

use crate::Failure;
use std::sync::OnceLock;
use tokio::runtime::{Builder, Handle, Runtime};

static RUNTIME: OnceLock<Runtime> = OnceLock::new();

/// The runtime's handle, the runtime made on first use.
///
/// # Errors
/// A [`Failure`] when the runtime cannot be made.
pub(crate) fn runtime() -> Result<Handle, Failure> {
    if let Some(runtime) = RUNTIME.get() {
        return Ok(runtime.handle().clone());
    }
    let made = Builder::new_multi_thread()
        .worker_threads(4)
        .thread_name("relay")
        .enable_all()
        .build()
        .map_err(|error| Failure(format!("the relay's runtime: {error}")))?;
    // Two cases may make one at once: the first kept is everyone's, the other dropped unused.
    Ok(RUNTIME.get_or_init(|| made).handle().clone())
}
