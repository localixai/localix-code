//! What a task links to (`resources`): a file of its project, a branch of a repository in it, a
//! terminal of the daemon. A link is a reference only: the file, the branch and the terminal are
//! never made, read, changed or deleted through it, a link to one that is gone stays and harms
//! nothing, and deleting the task leaves each as it was. Each is shown only to a device that may
//! reach its kind in the project's root (S1): a file or a branch with `files.read`, a terminal
//! with `terminals.shell`; a device adds and removes only links it may see, so one it may not see
//! is never lost by its change.

use serde::{Deserialize, Serialize};

use crate::ids::TerminalId;
use crate::wire::{OpenKind, Tagged, chars_within, present, text};

/// The most links one task holds.
pub const RESOURCES_MOST: usize = 32;

/// A path under the project's root as written there: relative, `/` between its parts, none of
/// them empty, `.` or `..`, no control character; 1 to 1024 characters. Where it leads on the disk
/// is decided when a client reads it, by the files' own rules (S2).
fn under_root(text: &str) -> Option<&str> {
    let parts_fit = text
        .split('/')
        .all(|part| !part.is_empty() && part != "." && part != "..");
    let fits = chars_within(text, 1, 1024)
        && parts_fit
        && !text.contains('\\')
        && !text.chars().any(char::is_control);
    fits.then_some(text)
}

text!(
    /// A path under a project's root: relative, no `.` or `..` part, 1 to 1024 characters.
    WorkPath,
    "a path under the project's root (relative, no . or .. part, 1 to 1024 characters)",
    under_root
);

/// A branch's name as Git takes one (`git check-ref-format --branch`): 1 to 255 bytes, no space,
/// control character or any of `~^:?*[\`, no `..` or `@{`, no part that starts with `.` or ends
/// with `.lock`, not starting with `-` or `/`, not ending with `/` or `.`, no `//`, not `@`.
#[expect(
    clippy::case_sensitive_file_extension_comparisons,
    reason = "Git refuses a part ending in `.lock` exactly, case and all"
)]
fn branch(text: &str) -> Option<&str> {
    let bad_char = text
        .chars()
        .any(|c| c.is_control() || c == ' ' || "~^:?*[\\".contains(c));
    let bad_part = text
        .split('/')
        .any(|part| part.is_empty() || part.starts_with('.') || part.ends_with(".lock"));
    let fits = (1..=255).contains(&text.len())
        && !bad_char
        && !bad_part
        && !text.contains("..")
        && !text.contains("@{")
        && !text.starts_with('-')
        && !text.ends_with('.')
        && text != "@";
    fits.then_some(text)
}

text!(
    /// A branch's name as Git takes one.
    BranchName,
    "a branch name Git takes (git check-ref-format --branch)",
    branch
);

/// One link of a task.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum WorkResource {
    /// A file or folder under the project's root.
    File {
        /// Its path under the root.
        path: WorkPath,
    },
    /// A branch of the repository at `repoPath` under the root, or of the root's own.
    GitBranch {
        /// The repository's folder under the root; absent, the root.
        #[serde(default, deserialize_with = "present")]
        #[serde(skip_serializing_if = "Option::is_none")]
        repo_path: Option<WorkPath>,
        /// The branch.
        branch: BranchName,
    },
    /// A terminal of the daemon, opened in the root or a folder under it; ids are a run's own,
    /// so after a restart it names a terminal that is gone.
    Terminal {
        /// The terminal.
        terminal_id: TerminalId,
    },
}

impl Tagged for WorkResource {
    const TAG: &'static str = "kind";
    const KINDS: &'static [&'static str] = &["file", "gitBranch", "terminal"];
}

/// A list of links a client sends, when present: 1 to [`RESOURCES_MOST`] (one named twice counts
/// once), each of a kind this build knows.
pub(super) fn some<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<Vec<WorkResource>>, D::Error> {
    within(Vec::<WorkResource>::deserialize(deserializer)?)
}

/// A task's links as a client reads them, when present: a kind a newer daemon added is read and
/// kept (D3).
pub(super) fn some_read<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<Vec<OpenKind<WorkResource>>>, D::Error> {
    within(Vec::<OpenKind<WorkResource>>::deserialize(deserializer)?)
}

fn within<T, E: serde::de::Error>(links: Vec<T>) -> Result<Option<Vec<T>>, E> {
    if (1..=RESOURCES_MOST).contains(&links.len()) {
        Ok(Some(links))
    } else {
        Err(E::custom("1 to 32 links"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_work_path_is_relative_with_no_dot_parts() {
        for good in ["a", "src/main.rs", "a b/c", ".env", "x..y"] {
            assert!(WorkPath::try_from(good.to_owned()).is_ok(), "{good}");
        }
        for bad in ["", "/a", "a/", "a//b", "./a", "a/..", "..", "a\\b", "a\nb"] {
            assert!(WorkPath::try_from(bad.to_owned()).is_err(), "{bad}");
        }
    }

    #[test]
    fn a_branch_name_is_one_git_takes() {
        for good in ["main", "feature/login", "v1.2", "a-b_c", "x@y"] {
            assert!(BranchName::try_from(good.to_owned()).is_ok(), "{good}");
        }
        let bad = [
            "", "@", "-x", "/x", "x/", "x.", "a..b", "a b", "a~b", "a^b", "a:b", "a?b", "a*b",
            "a[b", "a\\b", "a@{b", "a//b", ".a", "a/.b", "a.lock", "a/b.lock",
        ];
        for bad in bad {
            assert!(BranchName::try_from(bad.to_owned()).is_err(), "{bad}");
        }
    }
}
