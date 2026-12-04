//! A project's Git state read whole: the status, the line counts of each group, the branches,
//! the remote, the last commit and whether its upstream has it, the newest commits, and an
//! operation under way. A few short Git reads, run one after another on the project's worker.

use std::collections::BTreeMap;
use std::io::Read as _;
use std::path::{Path, PathBuf};

use super::log;
use super::numstat::{self, Counts};
use super::run::{Git, wait_for_lock};
use super::state::{
    Branch, Counted, Head, LastCommit, Operation, Picture, Repo, Snapshot, entries,
};
use super::status;

/// At most so many entries are told the side.
const TOLD: usize = 500;
/// Untracked files counted, at most so many, each at most so large; past that, no count.
const COUNTED: usize = 200;
const COUNTED_SIZE: u64 = 1024 * 1024;

/// The snapshot of the project at `root`, told as `seq`.
pub(super) fn snapshot(root: &Path, picture: Picture, seq: u64) -> Snapshot {
    let Some(git) = Git::find(root) else {
        return Snapshot::bare(Repo::NoGit, seq);
    };
    let Some((git_dir, prefix)) = located(&git) else {
        return Snapshot::bare(Repo::None, seq);
    };
    wait_for_lock(&git_dir);
    let read = |args: &[&str]| git.read(args).ok().filter(|ran| ran.ok).map(|ran| ran.out);
    let mut snap = Snapshot::bare(Repo::Ok, seq);
    let said = git.read(&[
        "status",
        "--porcelain=v2",
        "--branch",
        "-z",
        "--untracked-files=all",
        "--",
        ".",
    ]);
    let porcelain = match said {
        Ok(ran) if ran.ok => {
            let mut read = status::parse(&ran.out, &prefix);
            super::census::not_repos(root, &mut read.groups.changes);
            read
        }
        Ok(ran) => {
            snap.state.error = Some(super::failure::failure("Status", &ran.err));
            return snap;
        }
        Err(why) => {
            snap.state.error = Some(super::failure::failure("Status", &why));
            return snap;
        }
    };
    let counts = |cached: bool| {
        let mut args = vec!["diff", "--numstat", "-z", "-M", "--relative"];
        if cached {
            args.push("--cached");
        }
        args.extend(["--", "."]);
        read(&args)
            .map(|out| numstat::parse(&out))
            .unwrap_or_default()
    };
    let counted = Counted {
        staged: counts(true),
        tree: counts(false),
        untracked: untracked(root, &porcelain.groups.changes),
    };
    let (told, more) = entries(&porcelain.groups, &counted, picture, TOLD);
    let state = &mut snap.state;
    state.head = Head::of(&porcelain);
    state.groups = told;
    state.more = more;
    state.files = super::state::files(&porcelain.groups);
    state.operation = operation(&git_dir);
    state.branches = branches(read(&[
        "for-each-ref",
        "--sort=-committerdate",
        "--count=30",
        "--format=%(HEAD)%00%(refname:short)",
        "refs/heads",
    ]));
    let remotes = read(&["remote"]).unwrap_or_default();
    let remote = (remotes.lines().find(|name| *name == "origin"))
        .or_else(|| remotes.lines().next())
        .map(String::from);
    state.remote = remote.is_some();
    if porcelain.oid.is_some() {
        let summary = read(&["log", "-1", "--format=%s"]).unwrap_or_default();
        let pushed = state.head.upstream.is_some()
            && git
                .read(&["merge-base", "--is-ancestor", "HEAD", "@{upstream}"])
                .is_ok_and(|ran| ran.ok);
        state.last_commit = Some(LastCommit {
            summary: summary.trim_end().to_string(),
            pushed,
        });
        let kept = format!("-{}", log::KEPT);
        snap.commits = log::parse(&read(&["log", &kept, log::FORMAT]).unwrap_or_default());
    }
    snap.default_branch = remote.as_deref().and_then(|remote| {
        let head = format!("refs/remotes/{remote}/HEAD");
        let named = read(&["symbolic-ref", "--quiet", "--short", &head])?;
        let named = named
            .trim()
            .strip_prefix(&format!("{remote}/"))?
            .to_string();
        Some(named)
    });
    snap.remote = remote;
    snap.groups = porcelain.groups;
    snap.git_dir = Some(git_dir);
    snap
}

/// The repository's own folder and the project's folder under the repository's (`app/`, or
/// empty); none when the project's folder is in no repository.
fn located(git: &Git) -> Option<(PathBuf, String)> {
    let ran = git
        .read(&["rev-parse", "--absolute-git-dir", "--show-prefix"])
        .ok()
        .filter(|ran| ran.ok)?;
    let mut lines = ran.out.lines();
    let git_dir = PathBuf::from(lines.next()?);
    Some((git_dir, lines.next().unwrap_or_default().to_string()))
}

/// What Git ignores under the project, each folder once (`target/`) and each file on its own,
/// for the watch to pass over.
pub(super) fn ignored(root: &Path) -> Vec<String> {
    let Some(git) = Git::find(root) else {
        return vec![];
    };
    let args = [
        "ls-files",
        "--others",
        "--ignored",
        "--exclude-standard",
        "--directory",
        "-z",
        "--",
        ".",
    ];
    let said = git.read(&args).ok().filter(|ran| ran.ok);
    (said.map(|ran| ran.out).unwrap_or_default())
        .split('\0')
        .filter(|path| !path.is_empty())
        .map(String::from)
        .collect()
}

/// The operation Git is in the middle of, by the marks it leaves in its folder.
fn operation(git_dir: &Path) -> Option<Operation> {
    let has = |name: &str| git_dir.join(name).exists();
    if has("rebase-merge") || has("rebase-apply") {
        Some(Operation::Rebase)
    } else if has("MERGE_HEAD") {
        Some(Operation::Merge)
    } else if has("CHERRY_PICK_HEAD") {
        Some(Operation::CherryPick)
    } else if has("REVERT_HEAD") {
        Some(Operation::Revert)
    } else {
        None
    }
}

/// The local branches `for-each-ref` listed, `*` before the current one.
fn branches(said: Option<String>) -> Vec<Branch> {
    (said.unwrap_or_default().lines())
        .filter_map(|line| {
            let (mark, name) = line.split_once('\0')?;
            Some(Branch {
                name: name.to_string(),
                current: mark == "*",
            })
        })
        .collect()
}

/// The lines of the first untracked files among `changes`; none for one that is binary, too
/// large, or past the first so many.
fn untracked(root: &Path, changes: &[status::Change]) -> BTreeMap<String, Counts> {
    (changes.iter())
        .filter(|change| change.status == 'U')
        .take(COUNTED)
        .filter_map(|change| {
            let lines = lines_of(&root.join(&change.path))?;
            let counts = Counts {
                added: Some(lines),
                removed: Some(0),
            };
            Some((change.path.clone(), counts))
        })
        .collect()
}

/// The lines of a text file no larger than the limit.
fn lines_of(path: &Path) -> Option<u32> {
    let file = std::fs::File::open(path).ok()?;
    if !file.metadata().ok()?.is_file() || file.metadata().ok()?.len() > COUNTED_SIZE {
        return None;
    }
    let mut bytes = vec![];
    file.take(COUNTED_SIZE).read_to_end(&mut bytes).ok()?;
    if bytes.iter().take(8000).any(|byte| *byte == 0) {
        return None;
    }
    let ends = bytes.iter().filter(|byte| **byte == b'\n').count();
    let open = bytes.last().is_some_and(|byte| *byte != b'\n');
    u32::try_from(ends + usize::from(open)).ok()
}
