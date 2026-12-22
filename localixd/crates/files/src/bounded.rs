//! Reads of the machine that may never answer (a folder behind a macOS permission prompt nobody
//! can see under launchd, a network mount gone away): each is given up on at its deadline, so a
//! stuck path holds only the call that waits on it and the blocking thread it runs on, never the
//! daemon. Every ask reads for itself: one of a path still stuck holds a thread of its own.
//!
//! The reads themselves are the file system adapter's (`localixd-fs`, `bounded`), each off the
//! async threads and given up on after this long (S6).

use std::time::Duration;

/// How long one read of a file or folder may take; past it, the path is taken as unreadable.
pub const READ_DEADLINE: Duration = Duration::from_millis(2000);
