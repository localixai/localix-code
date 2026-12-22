//! The contract of the system's ports (AGENTS.md R6, LS-CORE-4): what every system's
//! implementation promises, written against [`localixd_os::Native`] alone, so the same suite runs
//! unchanged on each system the daemon is built for.
//!
//! - `checked`: a file reached by a checked path, no link on it followed;
//! - `files`: private files and folders, an offset read, a file's identity, programs, links;
//! - `machine`: what the machine is, as the system says it;
//! - `places`: the home, the daemon's folder, the cache, the base environment;
//! - `moves`: an entry moved to a name only while it is free;
//! - `shell`: the person's shell, its marks, the login `PATH`;
//! - `trash`: an entry sent to the person's trash.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a broken fixture is the test's failure (clippy.toml allows this in #[test] fns only)"
)]

mod checked;
mod files;
mod machine;
mod moves;
mod places;
mod shell;
mod trash;
