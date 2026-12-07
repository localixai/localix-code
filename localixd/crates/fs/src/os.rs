//! What the file adapter's watch is on each system (AGENTS.md R6), beyond the files and folders
//! `localixd_os` says: the one place it is named which system it runs on.

/// Whether a folder made under the watch must be looked into: inotify, on Linux, adds a new
/// folder's watch only after reading that it was made, so what was put in it first is missed.
/// `FSEvents` (macOS) watches the whole tree by path and needs no look.
pub(crate) const LOOKS_INTO_NEW_FOLDERS: bool = cfg!(target_os = "linux");
