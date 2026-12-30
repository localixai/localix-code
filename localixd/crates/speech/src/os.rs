//! What multiplies on this system, as a port (AGENTS.md R6): a Mac's processor has one unit for it, which all threads share.

#[cfg(target_os = "macos")]
mod macos;
#[cfg(not(target_os = "macos"))]
mod other;

/// This system's.
#[cfg(target_os = "macos")]
pub(crate) type Native = macos::MatrixUnit;
/// This system's.
#[cfg(not(target_os = "macos"))]
pub(crate) type Native = other::Threads;

/// What multiplies rows by columns.
pub(crate) trait Multiplies {
    /// It is one for all threads: shared out, they would only wait for each other.
    const IS_ONE: bool;
}
