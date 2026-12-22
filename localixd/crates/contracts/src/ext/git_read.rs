//! What a client reads of a folder's git beside its status: the uncommitted changes as one patch
//! and one commit, as a chat attaches them, and the repositories under the folder, as a view of
//! several side by side lists them.

use serde::{Deserialize, Serialize};

use crate::ext::files::Root;
use crate::ext::git_change::BranchName;
use crate::wire::{Meta, present, text};

/// The most repositories `_ai.localix/git/repositories` answers.
pub const GIT_REPOSITORIES: usize = 32;
/// How many folders down `_ai.localix/git/repositories` looks.
pub const GIT_REPOSITORY_DEPTH: usize = 3;

fn hash(text: &str) -> Option<&str> {
    ((4..=64).contains(&text.len()) && text.bytes().all(|byte| byte.is_ascii_hexdigit()))
        .then_some(text)
}

text!(
    /// A commit's hash, whole or its start: 4 to 64 hexadecimal digits.
    CommitHash,
    "a commit's hash",
    hash
);

/// What a patch holds (`_ai.localix/git/patch`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PatchOf {
    /// The work tree against the head, with the untracked files by name.
    WorkTree,
    /// What is staged against the head.
    Staged,
    /// The head's commits since its merge base with this branch.
    Since(BranchName),
}

/// `_ai.localix/git/patch`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct GitPatchParams {
    /// The folder.
    pub root: Root,
    /// What is staged against the head, rather than the work tree against the head.
    #[serde(default)]
    pub staged: bool,
    /// A branch, local or remote-tracking (`main`, `origin/main`): the head's commits since its
    /// merge base with it, rather than what is not committed. Not with `staged`.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub base: Option<BranchName>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/git/patch`'s result: the changes under the folder as one unified diff.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct GitPatchResult {
    /// The diff.
    pub patch: String,
    /// The files git does not track yet, by name (none with `staged`), at most
    /// [`GIT_FILES`](super::git::GIT_FILES).
    pub untracked: Vec<String>,
    /// The diff was cut at [`GIT_DIFF_BYTES`](super::git::GIT_DIFF_BYTES), or there were more
    /// untracked files.
    pub truncated: bool,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/git/show`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct GitShowParams {
    /// The folder.
    pub root: Root,
    /// The commit.
    pub commit: CommitHash,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/git/show`'s result: the commit's header, and what it touched under
/// the folder with its patch.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct GitShowResult {
    /// The commit as git shows it.
    pub text: String,
    /// Cut at [`GIT_DIFF_BYTES`](super::git::GIT_DIFF_BYTES).
    pub truncated: bool,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/git/repositories`'s result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct GitRepositoriesResult {
    /// Each repository's folder relative to the root (`""` the root itself), in the order of
    /// their paths, at most [`GIT_REPOSITORIES`].
    pub repositories: Vec<String>,
    /// There were more, or the folders looked into were too many to look into all.
    pub truncated: bool,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

crate::wire::objects!(
    GitPatchParams,
    GitPatchResult,
    GitShowParams,
    GitShowResult,
    GitRepositoriesResult,
);
