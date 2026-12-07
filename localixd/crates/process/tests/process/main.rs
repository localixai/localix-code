//! The process adapter's evidence, one test binary:
//!
//! - `runs`: one bounded run, its answer, its input and environment, its deadline and limit;
//! - `orphans`: nothing a child starts outlives it or its owner, shown by a pipe's end;
//! - `busy`: a program written a moment ago starts while other threads start processes (Linux);
//! - `batch`: a batch file found by its name and given its arguments whole (Windows).

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_in_result,
    reason = "test code: a broken fixture is the test's failure (clippy.toml allows this in #[test] fns only)"
)]

// Linux only: macOS has no ETXTBSY, and there each program written a moment ago takes about a
// third of a second to start, so the 600 starts would take minutes to show nothing.
#[cfg(windows)]
mod batch;
#[cfg(target_os = "linux")]
mod busy;
mod orphans;
mod runs;
mod support;
