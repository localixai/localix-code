//! Which changes on disk under a project matter to its Git view. Git's own busywork (objects
//! written, logs, locks taken and let go, the message of a commit under way) and what Git
//! ignores (`target/`, `node_modules/`) wake nothing; the index, refs, an operation's marks and
//! the work tree do. A `.gitignore` changed also changes what is ignored. A repository inside
//! the project's (`api/.git`) is one of its own: what its Git does says nothing to this one.

/// What a change at one path means.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Heard {
    Nothing,
    /// Read the state again.
    Change,
    /// Read what Git ignores again, then the state.
    Ignores,
}

/// Folders under `.git` whose changes say nothing new to the view.
const QUIET_DIRS: [&str; 5] = ["objects", "logs", "lfs", "hooks", "fsmonitor--daemon"];
/// Files Git writes on its way through an operation.
const QUIET_FILES: [&str; 4] = ["COMMIT_EDITMSG", "FETCH_HEAD", "ORIG_HEAD", ".DS_Store"];

/// What a change at `rel` (under the project's folder, names joined by `/`) means, `ignored`
/// being what Git ignores there (`target/` for a folder, `debug.log` for a file).
pub(super) fn heard(rel: &str, ignored: &[String]) -> Heard {
    let name = rel.rsplit('/').next().unwrap_or(rel);
    if name.ends_with(".lock") || QUIET_FILES.contains(&name) {
        return Heard::Nothing;
    }
    if rel.contains("/.git/") || rel.ends_with("/.git") {
        return Heard::Nothing;
    }
    if let Some(inside) = rel.strip_prefix(".git/") {
        let first = inside.split('/').next().unwrap_or(inside);
        return match (QUIET_DIRS.contains(&first), inside) {
            (true, _) => Heard::Nothing,
            (false, "info/exclude") => Heard::Ignores,
            (false, _) => Heard::Change,
        };
    }
    let ignored = ignored.iter().any(|entry| match entry.strip_suffix('/') {
        Some(folder) => rel == folder || rel.starts_with(entry.as_str()),
        None => rel == entry,
    });
    match (ignored, name) {
        (true, _) => Heard::Nothing,
        (false, ".gitignore") => Heard::Ignores,
        (false, _) => Heard::Change,
    }
}

#[cfg(test)]
#[path = "filter_tests.rs"]
mod tests;
