//! What a person changes in a folder's repository: staging,
//! committing, switching branches, discarding, and how git refuses.

use serde::{Deserialize, Serialize};

use crate::ext::files::{EntryPath, Root};
use crate::wire::{Meta, Open, Variant, chars_within, present, text};

/// The most paths one stage, unstage or discard names.
pub const GIT_PATHS: usize = 1000;
/// The code a git change is refused with; its `data` is a [`GitRefusal`].
pub const GIT_REFUSED: i32 = -32011;

/// `_ai.localix/git/stage` and `/unstage`'s params: 1 to [`GIT_PATHS`] paths, or `all`, one of
/// the two.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct GitPathsParams {
    /// The folder.
    pub root: Root,
    /// The paths.
    #[serde(
        default,
        deserialize_with = "paths",
        skip_serializing_if = "Option::is_none"
    )]
    pub paths: Option<Vec<EntryPath>>,
    /// Everything under the folder, rather than paths.
    #[serde(default)]
    pub all: bool,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/git/discard`'s params: as [`GitPathsParams`], and where untracked files go.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct GitDiscardParams {
    /// The folder.
    pub root: Root,
    /// The paths.
    #[serde(
        default,
        deserialize_with = "paths",
        skip_serializing_if = "Option::is_none"
    )]
    pub paths: Option<Vec<EntryPath>>,
    /// Everything under the folder, rather than paths.
    #[serde(default)]
    pub all: bool,
    /// Untracked files go to the person's trash, rather than being deleted.
    #[serde(default)]
    pub trash: bool,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

fn paths<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<Vec<EntryPath>>, D::Error> {
    let paths = Vec::<EntryPath>::deserialize(deserializer)?;
    if (1..=GIT_PATHS).contains(&paths.len()) {
        Ok(Some(paths))
    } else {
        Err(serde::de::Error::custom("1 to 1000 paths"))
    }
}

fn message(text: &str) -> Option<&str> {
    let kept = text.trim();
    chars_within(kept, 1, 65_536).then_some(kept)
}

text!(
    /// A commit's message: trimmed, 1 to 65536 characters.
    CommitMessage,
    "a commit message",
    message
);

/// `_ai.localix/git/commit`'s params: what is staged, with the person's own identity and hooks.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct GitCommitParams {
    /// The folder.
    pub root: Root,
    /// The message; with `amend` and none, the last commit's is kept.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub message: Option<CommitMessage>,
    /// Make the last commit again with what is staged, rather than a new one.
    #[serde(default)]
    pub amend: bool,
    /// Stage the changes of every tracked file under the folder first.
    #[serde(default)]
    pub all: bool,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/git/commit`'s result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct GitCommitResult {
    /// The new commit's hash.
    pub commit: String,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// The rules of `git check-ref-format` that matter here: no leading `-`, no trailing `/` or
/// `.`, no `..` or `@{`, no space, `~^:?*[\`, control character or DEL; 1 to 255 characters.
fn branch(text: &str) -> Option<&str> {
    let refused = text.starts_with('-')
        || text.ends_with(['/', '.'])
        || text.contains("..")
        || text.contains("@{")
        || text
            .chars()
            .any(|c| c.is_whitespace() || "~^:?*[\\".contains(c) || c < ' ' || c == '\u{7f}');
    (!refused && chars_within(text, 1, 255)).then_some(text)
}

text!(
    /// A local branch's name.
    BranchName,
    "a branch name",
    branch
);

/// `_ai.localix/git/checkout`'s params: an existing local branch.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct GitCheckoutParams {
    /// The folder.
    pub root: Root,
    /// The branch.
    pub branch: BranchName,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// Why git refused a change.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum GitErrorKind {
    /// The folder is in no repository.
    NotARepository,
    /// A commit with nothing staged.
    NothingStaged,
    /// Git has no identity to commit as.
    NoIdentity,
    /// No such local branch.
    UnknownBranch,
    /// Changes in the work tree would be lost (`paths` names them).
    WouldOverwrite,
    /// The block is no longer where the client saw it: read the diff again.
    Stale,
    /// No remote to fetch from, pull from or push to.
    NoRemote,
    /// No commit to undo.
    NoCommit,
    /// Git is not installed where the daemon looks for it.
    NoGit,
    /// Git failed otherwise.
    Failed,
}

impl Variant for GitErrorKind {}

/// The `data` of a [`GIT_REFUSED`] error.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct GitRefusal {
    /// Why.
    pub kind: Open<GitErrorKind>,
    /// Git's own words.
    pub message: String,
    /// The files concerned.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub paths: Option<Vec<String>>,
    /// The end of what git said, at most its last 200 lines, when it failed otherwise.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub output: Option<String>,
}

crate::wire::objects!(
    GitPathsParams,
    GitDiscardParams,
    GitCommitParams,
    GitCommitResult,
    GitCheckoutParams,
    GitRefusal,
);
