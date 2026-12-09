//! A folder's git repository: its status, a file's diff, the
//! branches and the log, and the changes a person makes to it.

use serde::{Deserialize, Serialize};

use crate::ext::files::{EntryPath, Root};
use crate::wire::{Count, Meta, Open, Variant, Whole, present};

pub use super::git_block::{GitApplyParams, GitBlock, GitBlockAction};
pub use super::git_change::{
    BranchName, CommitMessage, GIT_PATHS, GIT_REFUSED, GitCheckoutParams, GitCommitParams,
    GitCommitResult, GitDiscardParams, GitErrorKind, GitPathsParams, GitRefusal,
};
pub use super::git_read::PatchOf;
pub use super::git_read::{
    CommitHash, GIT_REPOSITORIES, GIT_REPOSITORY_DEPTH, GitPatchParams, GitPatchResult,
    GitRepositoriesResult, GitShowParams, GitShowResult,
};

/// The most branches a list answers.
pub const GIT_BRANCHES: usize = 1000;
/// The most commits a log page answers.
pub const GIT_LOG_PAGE: u64 = 200;
/// The most changed files a status answers; past it, `truncated`.
pub const GIT_FILES: usize = 5000;
/// The most bytes of a diff; past it, `truncated`.
pub const GIT_DIFF_BYTES: usize = 2 * 1024 * 1024;

/// A file's state in the index or the work tree.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum GitState {
    /// As in the head.
    Unmodified,
    /// Changed.
    Modified,
    /// New.
    Added,
    /// Gone.
    Deleted,
    /// Moved (`from` names where).
    Renamed,
    /// Copied (`from` names from what).
    Copied,
    /// A file become a link, or the other way.
    TypeChanged,
    /// Not tracked.
    Untracked,
    /// Ignored.
    Ignored,
    /// In a merge conflict.
    Conflicted,
}

impl Variant for GitState {}

/// An operation git is in the middle of, which the person finishes or abandons.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum GitOperation {
    /// A merge.
    Merge,
    /// A rebase.
    Rebase,
    /// A cherry-pick.
    CherryPick,
    /// A revert.
    Revert,
}

impl Variant for GitOperation {}

/// The lines a file's change adds and removes; not said of a binary file.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct GitLines {
    /// Lines added.
    pub added: Count,
    /// Lines removed.
    pub removed: Count,
}

/// `_ai.localix/git/status`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct GitStatusParams {
    /// The folder.
    pub root: Root,
    /// Say each file's lines added and removed, staged and changed.
    #[serde(default)]
    pub counts: bool,
    /// Say what git ignores under the folder.
    #[serde(default)]
    pub ignored: bool,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// One changed file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct GitFile {
    /// Its path.
    pub path: String,
    /// Where it was renamed or copied from.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub from: Option<String>,
    /// Its state in the index.
    pub index: Open<GitState>,
    /// Its state in the work tree.
    pub worktree: Open<GitState>,
    /// The lines its staged change adds and removes, when counts were asked.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub staged: Option<GitLines>,
    /// The lines its change in the work tree adds and removes (an untracked file's lines, all
    /// added), when counts were asked.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub changed: Option<GitLines>,
}

/// `_ai.localix/git/status`'s result: branch, upstream distance and every changed file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct GitStatusResult {
    /// The folder is in a repository.
    pub repository: bool,
    /// The branch checked out.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub branch: Option<String>,
    /// The head's commit.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub head: Option<String>,
    /// The branch's upstream.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub upstream: Option<String>,
    /// Commits ahead of the upstream.
    pub ahead: Count,
    /// Commits behind it.
    pub behind: Count,
    /// The changed files under the folder, at most [`GIT_FILES`].
    pub files: Vec<GitFile>,
    /// There were more.
    pub truncated: bool,
    /// The operation git is in the middle of.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub operation: Option<Open<GitOperation>>,
    /// The remote a push with no upstream goes to: `origin`, else the only one.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub remote: Option<String>,
    /// That remote's fetch address, any user name and password in it left out.
    #[serde(
        rename = "remoteUrl",
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub remote_url: Option<String>,
    /// The branch the remote's `HEAD` names (`main`), when the remote said one.
    #[serde(
        rename = "defaultBranch",
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub default_branch: Option<String>,
    /// What git ignores under the folder, a folder ending in `/`, at most [`GIT_FILES`], when
    /// asked.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub ignored: Option<Vec<String>>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/git/diff`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct GitDiffParams {
    /// The folder.
    pub root: Root,
    /// The file.
    pub path: EntryPath,
    /// The index against the head, rather than the work tree against the index.
    #[serde(default)]
    pub staged: bool,
    /// The whole file as context, rather than three lines.
    #[serde(default)]
    pub whole: bool,
    /// With `staged`, the path a rename staged came from.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub from: Option<EntryPath>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/git/diff`'s result: unified.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct GitDiffResult {
    /// The diff.
    pub diff: String,
    /// Cut at [`GIT_DIFF_BYTES`].
    pub truncated: bool,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// A local branch.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct GitBranch {
    /// Its name.
    pub name: String,
    /// Its commit.
    pub head: String,
    /// Its upstream.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub upstream: Option<String>,
    /// Commits ahead of the upstream.
    pub ahead: Count,
    /// Commits behind it.
    pub behind: Count,
    /// The upstream is gone.
    pub gone: bool,
}

/// `_ai.localix/git/branches`'s result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct GitBranchesResult {
    /// The folder is in a repository.
    pub repository: bool,
    /// The branch checked out.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub current: Option<String>,
    /// The branches, at most [`GIT_BRANCHES`].
    pub branches: Vec<GitBranch>,
    /// There were more.
    pub truncated: bool,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// How many commits of the log are left out.
pub type LogSkip = Whole<0, 1_000_000>;
/// How many commits a log page answers.
pub type LogLimit = Whole<1, GIT_LOG_PAGE>;

/// `_ai.localix/git/log`'s params: a page of the commits reachable from the head.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct GitLogParams {
    /// The folder.
    pub root: Root,
    /// Commits left out, newest first; 0 when not said.
    #[serde(default)]
    pub skip: LogSkip,
    /// The most commits; 50 when not said.
    #[serde(default = "fifty")]
    pub limit: LogLimit,
    /// A branch, local or remote-tracking: only the head's commits it does not hold.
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

const fn fifty() -> LogLimit {
    LogLimit::constant::<50>()
}

impl Default for LogSkip {
    fn default() -> Self {
        Self::constant::<0>()
    }
}

/// A commit.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct GitCommit {
    /// Its hash.
    pub hash: String,
    /// Its first line.
    pub subject: String,
    /// Who wrote it.
    pub author: String,
    /// When.
    pub date: String,
}

/// `_ai.localix/git/log`'s result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct GitLogResult {
    /// The commits, newest first.
    pub commits: Vec<GitCommit>,
    /// There are others after.
    pub more: bool,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

crate::wire::objects!(
    GitLines,
    GitStatusParams,
    GitFile,
    GitStatusResult,
    GitDiffParams,
    GitDiffResult,
    GitBranch,
    GitBranchesResult,
    GitLogParams,
    GitCommit,
    GitLogResult,
);
