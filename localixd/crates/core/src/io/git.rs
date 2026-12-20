//! Git runs the core asks for and their answers: the root is a real path the core read first (S2);
//! the shell drives `localixd-git`'s operation for the call (`Status::start`, `Stage::start`, …)
//! over `localixd-process` runs, hiding the daemon's own folder (`Hide`), and answers what it ended
//! with.

use localixd_contracts::ext::files::{EntryPath, Root};
use localixd_contracts::ext::git::{
    BranchName, CommitHash, CommitMessage, GitBlock, GitBlockAction, GitBranchesResult,
    GitDiffResult, GitLogResult, GitPatchResult, GitRefusal, GitRepositoriesResult, GitShowResult,
    GitStatusResult, LogLimit, LogSkip, PatchOf,
};

/// A git call: what to ask of the repository a folder is in.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GitCall {
    /// The folder, by its real path.
    pub root: Root,
    /// What to ask.
    pub op: GitOp,
}

/// Which files a change is made to: some paths, or everything under the folder.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum GitPaths {
    /// These paths.
    Some(Vec<EntryPath>),
    /// Everything under the folder.
    All,
}

/// What a commit is asked to be.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum GitMaking {
    /// A new commit with this message.
    New(CommitMessage),
    /// The last commit again, with this message or its own.
    Amend(Option<CommitMessage>),
}

/// What a git call asks; the reads need `files.read`, the changes `git.write` (the gate's).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum GitOp {
    /// The branch, the commit, the upstream and every changed file under the folder
    /// (`_ai.localix/git/status`).
    Status {
        /// Each file's lines added and removed.
        counts: bool,
        /// What git ignores under the folder.
        ignored: bool,
    },
    /// One file's diff (`_ai.localix/git/diff`).
    Diff {
        /// The file.
        path: EntryPath,
        /// The index against the head, else the work tree against the index.
        staged: bool,
        /// The whole file as context.
        whole: bool,
        /// Where a staged rename came from.
        from: Option<EntryPath>,
    },
    /// The local branches (`_ai.localix/git/branches`).
    Branches,
    /// A page of the head's history (`_ai.localix/git/log`).
    Log {
        /// How many to pass over.
        skip: LogSkip,
        /// How many to answer.
        limit: LogLimit,
        /// Only the commits this branch does not hold.
        base: Option<BranchName>,
    },
    /// Into the index as the work tree has them (`_ai.localix/git/stage`).
    Stage(GitPaths),
    /// Back out of the index (`_ai.localix/git/unstage`).
    Unstage(GitPaths),
    /// What is staged, committed as the person (`_ai.localix/git/commit`).
    Commit {
        /// A new commit or the last one again.
        making: GitMaking,
        /// Every tracked file under the folder staged first.
        all: bool,
    },
    /// Switched to an existing local branch (`_ai.localix/git/checkout`).
    Checkout(BranchName),
    /// The work tree's changes thrown away (`_ai.localix/git/discard`).
    Discard {
        /// What is thrown away.
        paths: GitPaths,
        /// Untracked files go to the person's trash rather than being deleted.
        trash: bool,
    },
    /// One change block staged, unstaged or reverted (`_ai.localix/git/apply`).
    Apply {
        /// The file.
        path: EntryPath,
        /// Where a staged rename came from.
        from: Option<EntryPath>,
        /// What is done.
        action: GitBlockAction,
        /// The block, as the client saw it.
        block: GitBlock,
    },
    /// The last commit undone, its changes left staged (`_ai.localix/git/uncommit`).
    Uncommit,
    /// A local branch made at the head and switched to (`_ai.localix/git/branch`).
    Branch(BranchName),
    /// The remotes fetched (`_ai.localix/git/fetch`).
    Fetch,
    /// The upstream pulled (`_ai.localix/git/pull`).
    Pull,
    /// The branch pushed (`_ai.localix/git/push`).
    Push,
    /// The folder made a repository (`_ai.localix/git/init`).
    Init,
    /// The changes under the folder as one patch (`_ai.localix/git/patch`).
    Patch(PatchOf),
    /// One commit (`_ai.localix/git/show`).
    Show(CommitHash),
    /// The repositories under the folder (`_ai.localix/git/repositories`).
    Repositories,
}

/// A git run's answer: what the operation ended with, or why not.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum GitAnswer {
    /// The operation ended.
    Ended(Result<GitDone, GitFailure>),
}

impl GitAnswer {
    /// The answer of a git run that ended before it said anything (its task panicked or was
    /// stopped), so the request that waits on it is answered rather than held (LXD-048).
    #[must_use]
    pub fn failed(why: &str) -> Self {
        Self::Ended(Err(GitFailure::Failed(why.to_owned())))
    }
}

/// What a git call ended with, one per kind of answer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum GitDone {
    /// A status.
    Status(Box<GitStatusResult>),
    /// A diff.
    Diff(GitDiffResult),
    /// The branches.
    Branches(GitBranchesResult),
    /// A page of history.
    Log(GitLogResult),
    /// A change with nothing to say: answered `{}`.
    Changed,
    /// A commit: its hash.
    Committed(String),
    /// The changes as one patch.
    Patch(GitPatchResult),
    /// A commit as git shows it.
    Show(GitShowResult),
    /// The repositories under the folder.
    Repositories(GitRepositoriesResult),
}

/// Why a git call did not end with an answer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum GitFailure {
    /// Git refused a change, said as `-32011` with the refusal as its data.
    Refused(GitRefusal),
    /// The path is in a folder no git call reaches: `-32602` `{ path, kind: "outside" }`.
    Hidden {
        /// The path, as asked.
        path: String,
    },
    /// A read failed (`git status failed: …`): the daemon's own error, its words for `details`.
    Failed(String),
}
