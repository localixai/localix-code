//! A project's Git read and changed by localixd ([`Daemon`] of the window's Git): the same git
//! calls the editor's and the phone's clients make, so what a status says, how a change block
//! is applied and where a discarded file goes are the daemon's to decide. Its answers are put
//! in the window's words here, and what it refused is told by kind; with no localixd nothing is
//! read or changed, and that is said.

use std::path::Path;
use std::sync::Arc;

use serde_json::{Value, json};

use crate::git::port::{
    self, Block, Branch, Commit, Counts, Daemon, Doing, File, Heard, HunkAction, Mark, Operation,
    Patch, Paths, Refusal, Status, Watching, Why,
};
use crate::terminal::daemon::{Client, GitChange, GitRefused};

/// [`Daemon`] through the app's connection to localixd.
pub(super) struct Git;

const NOT_RUNNING: &str = "localixd isn’t running";

/// The connection and `root` in words, or why there are none.
fn asking(root: &Path) -> Result<(&'static Client, &str), Refusal> {
    let client =
        super::places::daemon_here().ok_or_else(|| Refusal::new(Why::Unreached, NOT_RUNNING))?;
    let root = (root.to_str()).ok_or_else(|| {
        Refusal::new(
            Why::Failed,
            "the project’s folder has a name localixd can’t take",
        )
    })?;
    Ok((client, root))
}

/// What localixd refused, in the window's words.
pub(super) fn refusal(refused: GitRefused) -> Refusal {
    Refusal {
        why: why(&refused.kind),
        message: refused.message,
        output: refused.output,
    }
}

/// A refusal's kind as localixd names it.
pub(super) fn why(kind: &str) -> Why {
    match kind {
        "not-a-repository" => Why::NotARepository,
        "no-git" => Why::NoGit,
        "nothing-staged" => Why::NothingStaged,
        "no-identity" => Why::NoIdentity,
        "unknown-branch" => Why::UnknownBranch,
        "would-overwrite" => Why::WouldOverwrite,
        "stale" => Why::Stale,
        "no-remote" => Why::NoRemote,
        "no-commit" => Why::NoCommit,
        "failed" => Why::Failed,
        "unreached" => Why::Unreached,
        _ => Why::Other,
    }
}

/// A file's state as localixd names it.
pub(super) fn mark(state: &str) -> Mark {
    match state {
        "unmodified" => Mark::Unmodified,
        "modified" => Mark::Modified,
        "added" => Mark::Added,
        "deleted" => Mark::Deleted,
        "renamed" => Mark::Renamed,
        "copied" => Mark::Copied,
        "type-changed" => Mark::TypeChanged,
        "untracked" => Mark::Untracked,
        "ignored" => Mark::Ignored,
        "conflicted" => Mark::Conflicted,
        _ => Mark::Other,
    }
}

/// An operation under way as localixd names it; one it names that this window does not know is
/// shown as a merge, the one every client shows as under way.
pub(super) fn operation(name: &str) -> Operation {
    match name {
        "rebase" => Operation::Rebase,
        "cherry-pick" => Operation::CherryPick,
        "revert" => Operation::Revert,
        _ => Operation::Merge,
    }
}

/// A count of the wire, as `as_u64` reads it, as a count of the window.
fn count(of: Option<u64>) -> u32 {
    of.and_then(|count| u32::try_from(count).ok()).unwrap_or(0)
}

/// `doing` as the git call that makes it.
pub(super) fn change(doing: &Doing) -> GitChange {
    let paths = |paths: &Paths| match paths {
        Paths::These(paths) => json!({ "paths": paths }),
        Paths::All => json!({ "all": true }),
    };
    let (method, params) = match doing {
        Doing::Stage(these) => ("stage", paths(these)),
        Doing::Unstage(these) => ("unstage", paths(these)),
        Doing::Discard(these) => {
            let mut params = paths(these);
            params["trash"] = json!(true);
            ("discard", params)
        }
        Doing::Commit {
            message,
            amend,
            all,
        } => {
            let mut params = json!({ "amend": amend, "all": all });
            if let Some(message) = message {
                params["message"] = json!(message);
            }
            ("commit", params)
        }
        Doing::Uncommit => ("uncommit", json!({})),
        Doing::Checkout(branch) => ("checkout", json!({ "branch": branch })),
        Doing::Branch(branch) => ("branch", json!({ "branch": branch })),
        Doing::Fetch => ("fetch", json!({})),
        Doing::Pull => ("pull", json!({})),
        Doing::Push => ("push", json!({})),
        Doing::Init => ("init", json!({})),
        Doing::Apply {
            path,
            from,
            action,
            block,
        } => ("apply", applied(path, from.as_deref(), *action, block)),
    };
    GitChange { method, params }
}

/// The params of a change block applied.
fn applied(path: &str, from: Option<&str>, action: HunkAction, block: &Block) -> Value {
    let action = match action {
        HunkAction::Stage => "stage",
        HunkAction::Unstage => "unstage",
        HunkAction::Revert => "revert",
    };
    let mut params = json!({
        "path": path,
        "action": action,
        "block": {
            "oldStart": block.old_start,
            "oldLines": block.old_lines,
            "newStart": block.new_start,
            "newLines": block.new_lines,
            "lines": block.lines,
        },
    });
    if let Some(from) = from {
        params["from"] = json!(from);
    }
    params
}

impl Daemon for Git {
    fn status(&self, root: &Path, full: bool) -> Result<Status, Refusal> {
        let (client, root) = asking(root)?;
        let said = client.git_status(root, full).map_err(refusal)?;
        if !said.repository {
            return Err(Refusal::new(Why::NotARepository, "no repository here"));
        }
        let counts = |added: Option<u64>, removed: Option<u64>| Counts {
            added: Some(count(added)),
            removed: Some(count(removed)),
        };
        let files = (said.files.into_iter())
            .map(|file| File {
                index: mark(&file.index),
                worktree: mark(&file.worktree),
                staged: (file.staged)
                    .map(|lines| counts(lines.added.as_u64(), lines.removed.as_u64())),
                changed: (file.changed)
                    .map(|lines| counts(lines.added.as_u64(), lines.removed.as_u64())),
                path: file.path,
                from: file.from,
            })
            .collect();
        Ok(Status {
            branch: said.branch,
            head: said.head,
            upstream: said.upstream,
            ahead: count(said.ahead.as_u64()),
            behind: count(said.behind.as_u64()),
            files,
            operation: said.operation.as_deref().map(operation),
            remote: said.remote,
            default_branch: said.default_branch,
            ignored: said.ignored.unwrap_or_default(),
        })
    }

    fn branches(&self, root: &Path) -> Result<Vec<Branch>, Refusal> {
        let (client, root) = asking(root)?;
        let said = client.git_branches(root).map_err(refusal)?;
        let current = said.current;
        Ok((said.branches.into_iter())
            .map(|branch| Branch {
                current: current.as_deref() == Some(branch.name.as_str()),
                name: branch.name,
            })
            .collect())
    }

    fn log(&self, root: &Path, most: usize) -> Result<Vec<Commit>, Refusal> {
        let (client, root) = asking(root)?;
        let most = u64::try_from(most).unwrap_or(u64::MAX);
        let said = client.git_log(root, most).map_err(refusal)?;
        Ok((said.commits.into_iter())
            .map(|commit| Commit {
                when: port::seconds(&commit.date).unwrap_or(0),
                sha: commit.hash,
                subject: commit.subject,
            })
            .collect())
    }

    fn diff(
        &self,
        root: &Path,
        path: &str,
        staged: bool,
        from: Option<&str>,
    ) -> Result<(String, bool), Refusal> {
        let (client, root) = asking(root)?;
        let said = client.git_diff(root, path, staged, from).map_err(refusal)?;
        Ok((said.diff, said.truncated))
    }

    fn change(&self, root: &Path, doing: &Doing) -> Result<(), Refusal> {
        let (client, root) = asking(root)?;
        client.git_change(root, change(doing)).map_err(refusal)
    }

    fn patch(&self, root: &Path, staged: bool) -> Result<Patch, Refusal> {
        let (client, root) = asking(root)?;
        let said = client.git_patch(root, staged).map_err(refusal)?;
        Ok(Patch {
            patch: said.patch,
            untracked: said.untracked,
            truncated: said.truncated,
        })
    }

    fn show(&self, root: &Path, commit: &str) -> Result<(String, bool), Refusal> {
        let (client, root) = asking(root)?;
        let said = client.git_show(root, commit).map_err(refusal)?;
        Ok((said.text, said.truncated))
    }

    fn repositories(&self, root: &Path) -> Result<Vec<String>, Refusal> {
        let (client, root) = asking(root)?;
        let said = client.git_repositories(root).map_err(refusal)?;
        Ok(said.repositories)
    }

    fn watch(&self, root: &Path, heard: Heard) -> Result<Watching, String> {
        let (client, root) = asking(root).map_err(|refused| refused.message)?;
        let hearer: crate::terminal::daemon::FilesHearer =
            Arc::new(move |dirs, git| heard(dirs, git));
        Ok(Box::new(client.watch_files(root, hearer)?))
    }
}

#[cfg(test)]
#[path = "git_daemon_tests.rs"]
mod tests;
