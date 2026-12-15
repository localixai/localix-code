//! What the file adapter's watch is on each system (AGENTS.md R6), beyond the files and folders
//! `localixd_os` says: the one place it is named which system it runs on.

/// Whether a folder made under the watch must be looked into: inotify, on Linux, adds a new
/// folder's watch only after reading that it was made, so what was put in it first is missed.
/// Windows (`ReadDirectoryChangesW`, recursive) reports a folder moved in from outside the watch
/// as made, and nothing of what it holds. `FSEvents` (macOS) watches the whole tree by path and
/// needs no look.
pub(crate) const LOOKS_INTO_NEW_FOLDERS: bool = cfg!(any(target_os = "linux", windows));

/// Whether that look goes into the new folder's folders too: on Windows, where the folder may
/// have come in whole, filled; inotify reports each folder made under it as made, one by one.
pub(crate) const LOOKS_DEEP_INTO_NEW_FOLDERS: bool = cfg!(windows);

/// The folders in which the system guards other apps' data with a question of its own, each as the
/// names that lead to it: on macOS a look into another app's container makes the system ask the
/// person whether this program may access data from other apps, blamed on the app that started
/// the daemon. A watch never looks inside one below its root (`watch/guard.rs`); a root opened
/// inside one is the person's own ask and is watched as any other.
pub(crate) const GUARDED: &[&[&str]] = if cfg!(target_os = "macos") {
    &[&["Library", "Containers"], &["Library", "Group Containers"]]
} else {
    &[]
};
