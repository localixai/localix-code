//! An operation as a page asks for it (`git do <json>`), checked against the last snapshot
//! before anything runs, and the Git commands it is. A path a page names must be in the
//! snapshot's group the operation takes from; a folder (`src/`) means everything of that
//! group under it. Nothing here runs: `act.rs` does.

use serde::Deserialize;

use super::state::{Repo, Snapshot};
use super::status::Change;

/// An operation in the page's words.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "op", rename_all = "kebab-case")]
pub(crate) enum Op {
    Stage {
        paths: Vec<String>,
    },
    Unstage {
        paths: Vec<String>,
    },
    Discard {
        paths: Vec<String>,
    },
    StageAll,
    UnstageAll,
    DiscardAll,
    Commit {
        #[serde(default)]
        message: String,
        #[serde(default)]
        amend: bool,
        #[serde(default)]
        tracked: bool,
    },
    UndoCommit,
    Checkout {
        branch: String,
    },
    NewBranch {
        #[serde(default)]
        name: Option<String>,
    },
    Fetch,
    Pull,
    Push,
    Init,
    Open {
        path: String,
    },
}

/// An operation checked against a snapshot: what it acts on is there.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Checked {
    Stage(Vec<Change>),
    Unstage(Vec<Change>),
    Discard(Vec<Change>),
    StageAll,
    UnstageAll,
    DiscardAll,
    Commit {
        message: String,
        amend: bool,
        tracked: bool,
    },
    UndoCommit,
    Checkout(String),
    /// A new branch whose name is still to be asked.
    NameBranch,
    NewBranch(String),
    Fetch,
    Pull,
    Push,
    Init,
    /// A file to open as the Files view would; nothing of Git runs.
    Open(String),
}

impl Checked {
    /// What the side shows as busy while it runs.
    pub(crate) fn busy(&self) -> &'static str {
        match self {
            Self::Stage(_) | Self::StageAll => "stage",
            Self::Unstage(_) | Self::UnstageAll => "unstage",
            Self::Discard(_) | Self::DiscardAll => "discard",
            Self::Commit { .. } => "commit",
            Self::UndoCommit => "undo-commit",
            Self::Checkout(_) => "checkout",
            Self::NameBranch | Self::NewBranch(_) => "new-branch",
            Self::Fetch => "fetch",
            Self::Pull => "pull",
            Self::Push => "push",
            Self::Init => "init",
            Self::Open(_) => "open",
        }
    }

    /// Its title in a failure: `Commit` failed.
    pub(crate) fn title(&self) -> &'static str {
        match self {
            Self::Stage(_) | Self::StageAll => "Stage",
            Self::Unstage(_) | Self::UnstageAll => "Unstage",
            Self::Discard(_) | Self::DiscardAll => "Discard",
            Self::Commit { .. } => "Commit",
            Self::UndoCommit => "Undo commit",
            Self::Checkout(_) => "Checkout",
            Self::NameBranch | Self::NewBranch(_) => "New branch",
            Self::Fetch => "Fetch",
            Self::Pull => "Pull",
            Self::Push => "Push",
            Self::Init => "Initialize",
            Self::Open(_) => "Open",
        }
    }

    /// A new branch named `name` as the person typed it, when a branch may be called so.
    pub(crate) fn named(name: &str) -> Result<Self, String> {
        branch_name(name.trim()).map(Self::NewBranch)
    }
}

/// How long a command may take.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Limit {
    /// A change to the repository on this machine.
    Local,
    /// A commit, whose hooks may run a while.
    Commit,
    /// Fetch, pull, push.
    Network,
}

/// One Git command: its arguments after the ones every call takes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Step {
    pub(crate) args: Vec<String>,
    pub(crate) limit: Limit,
}

/// What an operation does: files moved to the Trash first, then the commands in order.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Plan {
    pub(crate) trash: Vec<String>,
    pub(crate) steps: Vec<Step>,
}

/// `op` checked against `snap`; why not, when it does not hold.
pub(crate) fn check(op: Op, snap: &Snapshot) -> Result<Checked, String> {
    let state = &snap.state;
    if !matches!(op, Op::Init) && state.repo != Repo::Ok {
        return Err("the folder is not a Git repository".into());
    }
    let groups = &snap.groups;
    Ok(match op {
        Op::Stage { paths } => {
            let from = [&groups.changes[..], &groups.conflicts[..]].concat();
            Checked::Stage(picked(&paths, &from)?)
        }
        Op::Unstage { paths } => Checked::Unstage(picked(&paths, &groups.staged)?),
        Op::Discard { paths } => Checked::Discard(picked(&paths, &groups.changes)?),
        Op::StageAll => Checked::StageAll,
        Op::UnstageAll => Checked::UnstageAll,
        Op::DiscardAll => Checked::DiscardAll,
        Op::Commit {
            message,
            amend,
            tracked,
        } => Checked::Commit {
            message,
            amend,
            tracked,
        },
        Op::UndoCommit if state.last_commit.is_some() => Checked::UndoCommit,
        Op::UndoCommit => return Err("there is no commit to undo".into()),
        Op::Checkout { branch } => {
            let known = (state.branches.iter()).any(|known| known.name == branch && !known.current);
            if !known {
                return Err(format!("`{branch}` is no other local branch"));
            }
            Checked::Checkout(branch)
        }
        Op::NewBranch { name: None } => Checked::NameBranch,
        Op::NewBranch { name: Some(name) } => Checked::named(&name)?,
        Op::Fetch => Checked::Fetch,
        Op::Pull => Checked::Pull,
        Op::Push if state.head.upstream.is_some() || snap.remote.is_some() => Checked::Push,
        Op::Push => return Err("there is no remote to push to".into()),
        Op::Init if state.repo == Repo::None => Checked::Init,
        Op::Init => return Err("the folder is a Git repository already".into()),
        Op::Open { path } if super::relative(&path) => Checked::Open(path),
        Op::Open { path } => return Err(format!("`{path}` is not a path in the project")),
    })
}

/// The entries of `group` that `paths` name, each once: a path itself, or a folder (`src/`)
/// for every entry under it. None, or one not there, is refused.
fn picked(paths: &[String], group: &[Change]) -> Result<Vec<Change>, String> {
    let mut picked: Vec<Change> = vec![];
    for path in paths {
        let folder = path.strip_suffix('/');
        if !super::relative(folder.unwrap_or(path)) {
            return Err(format!("`{path}` is not a path in the project"));
        }
        let under: Vec<&Change> = (group.iter())
            .filter(|change| match folder {
                Some(_) => change.path.starts_with(path.as_str()),
                None => change.path == *path,
            })
            .collect();
        if under.is_empty() {
            return Err(format!("`{path}` is not in that group of the last read"));
        }
        for change in under {
            if !picked.iter().any(|known| known.path == change.path) {
                picked.push(change.clone());
            }
        }
    }
    if picked.is_empty() {
        return Err("no path was named".into());
    }
    Ok(picked)
}

/// A branch's name, when it may be one and cannot be read as an option.
fn branch_name(name: &str) -> Result<String, String> {
    let fits = !name.is_empty()
        && !name.starts_with('-')
        && !name.chars().any(|c| c.is_whitespace() || c.is_control());
    match fits {
        true => Ok(name.to_string()),
        false => Err(format!("`{name}` cannot be a branch's name")),
    }
}

/// The commands `checked` runs against `snap`. An undo, which depends on whether the commit
/// has a parent, and a discard of every change, which reads the untracked folders first, are
/// finished by `act.rs`.
pub(crate) fn plan(checked: &Checked, snap: &Snapshot) -> Plan {
    let local = |args: &[&str]| Step {
        args: args.iter().map(ToString::to_string).collect(),
        limit: Limit::Local,
    };
    let with_paths = |args: &[&str], changes: &[Change], from_too: bool| {
        let mut step = local(args);
        step.args.push("--".into());
        for change in changes {
            step.args.push(change.path.clone());
            if let Some(from) = change.from.as_ref().filter(|_| from_too) {
                step.args.push(from.clone());
            }
        }
        step
    };
    let born = snap.state.head.head.is_some();
    let mut plan = Plan::default();
    match checked {
        Checked::Stage(changes) => plan.steps.push(with_paths(&["add", "-A"], changes, false)),
        Checked::Unstage(changes) if born => {
            plan.steps
                .push(with_paths(&["restore", "--staged"], changes, true));
        }
        Checked::Unstage(changes) => {
            (plan.steps).push(with_paths(&["rm", "--cached", "-r", "-q"], changes, true));
        }
        Checked::Discard(changes) => {
            let (untracked, tracked): (Vec<Change>, Vec<Change>) = changes
                .iter()
                .cloned()
                .partition(|change| change.status == 'U');
            plan.trash = untracked.into_iter().map(|change| change.path).collect();
            if !tracked.is_empty() {
                plan.steps
                    .push(with_paths(&["restore", "--worktree"], &tracked, false));
            }
        }
        Checked::StageAll => plan.steps.push(local(&["add", "-A", "--", "."])),
        Checked::UnstageAll if born => plan.steps.push(local(&["reset", "-q", "--", "."])),
        Checked::UnstageAll => plan
            .steps
            .push(local(&["rm", "--cached", "-r", "-q", "--", "."])),
        Checked::DiscardAll => {
            if (snap.groups.changes.iter()).any(|change| change.status != 'U') {
                plan.steps
                    .push(local(&["restore", "--worktree", "--", "."]));
            }
        }
        Checked::Commit {
            message,
            amend,
            tracked,
        } => plan.steps.extend(commit(message, *amend, *tracked)),
        Checked::Checkout(branch) => plan.steps.push(local(&["switch", branch])),
        Checked::NewBranch(name) => plan.steps.push(local(&["switch", "-c", name])),
        Checked::Fetch => plan.steps.push(network(&["fetch"])),
        Checked::Pull => plan.steps.push(network(&["pull", "--no-edit"])),
        Checked::Push => match (&snap.state.head.upstream, &snap.remote) {
            (None, Some(remote)) => plan.steps.push(network(&["push", "-u", remote, "HEAD"])),
            _ => plan.steps.push(network(&["push"])),
        },
        Checked::Init => plan.steps.push(local(&["init"])),
        Checked::UndoCommit | Checked::NameBranch | Checked::Open(_) => {}
    }
    plan
}

fn network(args: &[&str]) -> Step {
    Step {
        args: args.iter().map(ToString::to_string).collect(),
        limit: Limit::Network,
    }
}

/// A commit's commands: tracked files staged first (`Commit Tracked`), and an amend with no
/// message keeps the last one.
fn commit(message: &str, amend: bool, tracked: bool) -> Vec<Step> {
    let mut steps = vec![];
    if tracked {
        steps.push(Step {
            args: ["add", "-u", "--", "."].map(String::from).to_vec(),
            limit: Limit::Local,
        });
    }
    let mut args = vec!["commit".to_string()];
    if amend {
        args.push("--amend".into());
    }
    match message.trim() {
        "" if amend => args.push("--no-edit".into()),
        _ => args.push(format!("--message={message}")),
    }
    steps.push(Step {
        args,
        limit: Limit::Commit,
    });
    steps
}

#[cfg(test)]
#[path = "op_tests.rs"]
mod tests;
