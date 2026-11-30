//! A project's newest commits as a chat offers them to attach: each one's name, the first line
//! of its message, and when it was made. Read from `git log` in [`FORMAT`], pure.

use serde::Serialize;

/// How many commits a snapshot keeps.
pub(super) const KEPT: usize = 20;
/// What `git log` prints of each commit: its name, its time in seconds, its subject.
pub(super) const FORMAT: &str = "--format=%H%x00%ct%x00%s";

/// One commit, newest first in a list.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(crate) struct Commit {
    /// Its whole name.
    pub(crate) sha: String,
    /// The first line of its message.
    pub(crate) subject: String,
    /// When it was committed, in seconds since 1970.
    pub(crate) when: i64,
}

/// The commits `git log` printed in [`FORMAT`]; a line that is no commit is passed over.
pub(super) fn parse(said: &str) -> Vec<Commit> {
    (said.lines())
        .filter_map(|line| {
            let mut parts = line.splitn(3, '\0');
            let sha = parts.next().filter(|sha| is_named(sha))?;
            let when = parts.next()?.parse().ok()?;
            let subject = parts.next()?;
            Some(Commit {
                sha: sha.to_string(),
                subject: subject.to_string(),
                when,
            })
        })
        .collect()
}

/// Whether `name` names a commit as Git writes its hash (4 to 64 hex digits): what a page asks
/// for is given to Git only so, never as an option or a range.
pub(crate) fn is_named(name: &str) -> bool {
    (4..=64).contains(&name.len()) && name.bytes().all(|byte| byte.is_ascii_hexdigit())
}

#[cfg(test)]
#[path = "log_tests.rs"]
mod tests;
