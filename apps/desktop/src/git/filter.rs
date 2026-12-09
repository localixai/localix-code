//! Which changes under a project matter to its Git view. localixd tells the folders whose
//! entries changed, and the repository's own changes apart (an index, a ref, an operation's
//! marks: its own busywork, objects written, it keeps to itself). What git ignores (`target/`,
//! `node_modules/`) wakes nothing, nor does a repository inside the project's (`api/.git`): what
//! its git does says nothing to this one. Every other folder does.

/// Whether a change of folder `dir` (under the project, names joined by `/`, `""` itself)
/// matters, `ignored` being what git ignores there (`target/` for a folder).
pub(super) fn matters(dir: &str, ignored: &[String]) -> bool {
    if dir.split('/').any(|part| part == ".git") {
        return false;
    }
    !ignored.iter().any(|entry| {
        entry
            .strip_suffix('/')
            .is_some_and(|folder| dir == folder || dir.starts_with(entry.as_str()))
    })
}

#[cfg(test)]
#[path = "filter_tests.rs"]
mod tests;
