//! What the window's Git asks of localixd, the one place git runs for every client of the
//! person's machine: a folder's status, branches, commits and comparisons read, a change made,
//! what a chat attaches read, the repositories under a folder listed, and a folder followed.
//! The app's side of it is `desk/git_daemon.rs` over the connection to localixd, set once
//! with [`serve`] where the desk is made; the tests give their own. Its answers are in the
//! window's words, the daemon's types left at that edge, so nothing here knows the wire.

use std::path::Path;
use std::sync::{Arc, OnceLock};

pub(crate) use super::act::HunkAction;
pub(crate) use super::hunk::Block;
pub(crate) use super::log::{Commit, seconds};
pub(crate) use super::state::{Branch, Counts, Operation};

/// A file's state in the index or the work tree.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Mark {
    Unmodified,
    Modified,
    Added,
    Deleted,
    Renamed,
    Copied,
    TypeChanged,
    Untracked,
    Ignored,
    Conflicted,
    /// A state a newer localixd names that this window does not know: read as changed.
    Other,
}

/// One changed file under the folder, as git's status says it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct File {
    /// From the folder, names joined by `/`.
    pub(crate) path: String,
    /// Where a rename or a copy came from.
    pub(crate) from: Option<String>,
    pub(crate) index: Mark,
    pub(crate) worktree: Mark,
    /// The lines staged and changed; none when not counted (a binary file).
    pub(crate) staged: Option<Counts>,
    pub(crate) changed: Option<Counts>,
}

/// A folder's status, read whole.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Status {
    pub(crate) branch: Option<String>,
    /// The head's commit; none before the first.
    pub(crate) head: Option<String>,
    pub(crate) upstream: Option<String>,
    pub(crate) ahead: u32,
    pub(crate) behind: u32,
    pub(crate) files: Vec<File>,
    pub(crate) operation: Option<Operation>,
    /// The remote a branch with no upstream is published to.
    pub(crate) remote: Option<String>,
    /// The branch that remote's `HEAD` names.
    pub(crate) default_branch: Option<String>,
    /// What git ignores under the folder: a folder once (`target/`), a file on its own.
    pub(crate) ignored: Vec<String>,
}

/// The files a change takes: these, or every one under the folder.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Paths {
    These(Vec<String>),
    All,
}

/// A change to a repository, as localixd makes it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Doing {
    Stage(Paths),
    Unstage(Paths),
    /// Put back as the index has it; an untracked file goes to the person's trash.
    Discard(Paths),
    Commit {
        /// None with `amend`: the last commit's message kept.
        message: Option<String>,
        amend: bool,
        /// The tracked files staged first.
        all: bool,
    },
    Uncommit,
    Checkout(String),
    Branch(String),
    Fetch,
    Pull,
    Push,
    Init,
    /// One change block of `path`, only where it was seen.
    Apply {
        path: String,
        from: Option<String>,
        action: HunkAction,
        block: Block,
    },
}

/// Why localixd did not do what was asked, by kind.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Why {
    NotARepository,
    NoGit,
    NothingStaged,
    NoIdentity,
    UnknownBranch,
    WouldOverwrite,
    /// The block is not where it was seen: nothing was done.
    Stale,
    NoRemote,
    NoCommit,
    /// Git ran and failed: what it said is the output.
    Failed,
    /// localixd is not running, or did not answer.
    Unreached,
    /// A refusal this window does not know.
    Other,
}

/// What localixd said instead of doing it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Refusal {
    pub(crate) why: Why,
    pub(crate) message: String,
    /// The end of what git said, when it ran.
    pub(crate) output: Option<String>,
}

impl Refusal {
    /// A refusal of `why`, in `message`.
    pub(crate) fn new(why: Why, message: impl Into<String>) -> Self {
        Self {
            why,
            message: message.into(),
            output: None,
        }
    }
}

/// What a chat attaches of the uncommitted changes: their patch, the untracked files by name.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Patch {
    pub(crate) patch: String,
    pub(crate) untracked: Vec<String>,
    pub(crate) truncated: bool,
}

/// Who hears a followed folder: the folders under it that changed (none: read everything
/// again) and whether the repository itself changed. Called off the worker's thread.
pub(crate) type Heard = Arc<dyn Fn(Option<&[String]>, bool) + Send + Sync>;
/// A folder followed while this lives.
pub(crate) type Watching = Box<dyn Send + Sync>;

/// localixd's Git, as the window asks it. Every path is under the absolute, real `root`.
pub(crate) trait Daemon: Send + Sync {
    /// The status; with `full`, each file's lines and what git ignores too.
    fn status(&self, root: &Path, full: bool) -> Result<Status, Refusal>;
    /// The local branches, newest first.
    fn branches(&self, root: &Path) -> Result<Vec<Branch>, Refusal>;
    /// The newest `most` commits of the head.
    fn log(&self, root: &Path, most: usize) -> Result<Vec<Commit>, Refusal>;
    /// `path`'s unified diff, the whole file as context: the index against the head
    /// (`staged`, from where a rename came) or the work tree against the index; an untracked
    /// file's whole text as added. Whether it was cut short beside it.
    fn diff(
        &self,
        root: &Path,
        path: &str,
        staged: bool,
        from: Option<&str>,
    ) -> Result<(String, bool), Refusal>;
    /// `doing` done.
    fn change(&self, root: &Path, doing: &Doing) -> Result<(), Refusal>;
    /// The uncommitted changes against the head, or with `staged` only those staged.
    fn patch(&self, root: &Path, staged: bool) -> Result<Patch, Refusal>;
    /// One commit, its message, its files' counts and its patch; whether it was cut short.
    fn show(&self, root: &Path, commit: &str) -> Result<(String, bool), Refusal>;
    /// The repositories at and under `root`, as folders from it (`""` the root itself).
    fn repositories(&self, root: &Path) -> Result<Vec<String>, Refusal>;
    /// `root` followed while the answer lives.
    ///
    /// # Errors
    /// Why it is not followed.
    fn watch(&self, root: &Path, heard: Heard) -> Result<Watching, String>;
}

static DAEMON: OnceLock<Arc<dyn Daemon>> = OnceLock::new();

/// `daemon` as the one every project's Git asks from now on; a second is not taken.
pub(crate) fn serve(daemon: Arc<dyn Daemon>) {
    if DAEMON.set(daemon).is_err() {
        log::warn!("git: a second localixd for Git was not taken");
    }
}

/// The daemon Git asks: the one served, or one that answers that there is none.
pub(crate) fn daemon() -> Arc<dyn Daemon> {
    DAEMON
        .get()
        .cloned()
        .unwrap_or_else(|| Arc::new(Absent) as Arc<dyn Daemon>)
}

/// No localixd served: every question answered so.
struct Absent;

const ABSENT: &str = "localixd isn’t running";

impl Daemon for Absent {
    fn status(&self, _: &Path, _: bool) -> Result<Status, Refusal> {
        Err(Refusal::new(Why::Unreached, ABSENT))
    }
    fn branches(&self, _: &Path) -> Result<Vec<Branch>, Refusal> {
        Err(Refusal::new(Why::Unreached, ABSENT))
    }
    fn log(&self, _: &Path, _: usize) -> Result<Vec<Commit>, Refusal> {
        Err(Refusal::new(Why::Unreached, ABSENT))
    }
    fn diff(&self, _: &Path, _: &str, _: bool, _: Option<&str>) -> Result<(String, bool), Refusal> {
        Err(Refusal::new(Why::Unreached, ABSENT))
    }
    fn change(&self, _: &Path, _: &Doing) -> Result<(), Refusal> {
        Err(Refusal::new(Why::Unreached, ABSENT))
    }
    fn patch(&self, _: &Path, _: bool) -> Result<Patch, Refusal> {
        Err(Refusal::new(Why::Unreached, ABSENT))
    }
    fn show(&self, _: &Path, _: &str) -> Result<(String, bool), Refusal> {
        Err(Refusal::new(Why::Unreached, ABSENT))
    }
    fn repositories(&self, _: &Path) -> Result<Vec<String>, Refusal> {
        Err(Refusal::new(Why::Unreached, ABSENT))
    }
    fn watch(&self, _: &Path, _: Heard) -> Result<Watching, String> {
        Err(ABSENT.into())
    }
}

#[cfg(test)]
#[path = "port_fake.rs"]
pub(crate) mod fake;
