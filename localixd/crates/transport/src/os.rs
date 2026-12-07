//! The local endpoint as a port (AGENTS.md R6, LS-CORE-4): a named place on the machine that
//! only its owner may connect to, which `Socket` claims, listens on and dials. What it is on one
//! system (a Unix socket file on Unix, a named pipe and a file naming it on Windows) is the system's module alone; `Socket` above it, its
//! claim, its pid file and its WebSocket, is the same everywhere. Its contract is
//! `tests/transport/main.rs`'s socket cases, written against `Socket` alone.

use std::fmt::Debug;
use std::fs::FileType;
use std::future::Future;
use std::io;
use std::path::Path;

use tokio::io::{AsyncRead, AsyncWrite};

#[cfg(unix)]
mod unix;
#[cfg(windows)]
mod windows;

/// This system's endpoint.
#[cfg(unix)]
pub(crate) type Native = unix::Unix;
/// This system's endpoint.
#[cfg(windows)]
pub(crate) type Native = windows::Windows;

#[cfg(unix)]
pub use unix::Stream as LocalStream;
#[cfg(windows)]
pub use windows::Stream as LocalStream;

/// A local endpoint as one system has it.
pub(crate) trait Endpoint {
    /// What listens on it.
    type Listener: Debug + Send + Sync;
    /// One connection.
    type Stream: AsyncRead + AsyncWrite + Unpin + Send + 'static;

    /// The longest path the system takes for one.
    const MOST_PATH_BYTES: usize;

    /// Whether the file at `path`, of this kind, is an endpoint (one a gone daemon left may be
    /// replaced), not some other file that must be left alone.
    fn is_endpoint(path: &Path, kind: FileType) -> bool;

    /// Listens at `path`, which nothing holds, the endpoint its owner's alone (S4).
    ///
    /// # Errors
    /// What the system said.
    fn bind(path: &Path) -> io::Result<Self::Listener>;

    /// The next connection to `listener`.
    fn accept(listener: &Self::Listener) -> impl Future<Output = io::Result<Self::Stream>> + Send;

    /// Connects to whoever listens at `path`.
    fn dial(path: &Path) -> impl Future<Output = io::Result<Self::Stream>> + Send;
}
