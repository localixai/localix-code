//! A project's list of repositories kept true while its Git view is in sight: the project's
//! folder watched, a `.git` that came or went (a clone, a `git init`, a folder removed) makes
//! the list read again whole, and a change inside one repository reads that one's line again.
//! Reads wait for a burst of changes to settle, one at a time on a thread of the census's own,
//! and the list is told whoever made the census after each.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex, Weak};
use std::time::{Duration, Instant};

use crate::files::{Change, Watch};

use super::super::nested::{self, DEPTH};
use super::{Summary, summary, survey};

/// A read waits this long after the last change heard...
const SETTLE: Duration = Duration::from_millis(500);
/// ...and never longer than this after the first.
const SETTLE_MOST: Duration = Duration::from_secs(3);
/// Folders whose changes are a tool's, never a change to a repository's line.
const QUIET: [&str; 2] = ["node_modules", "target"];

type Told = dyn Fn(&[Summary]) + Send + Sync;

/// What waits for the census's thread.
#[derive(Default)]
struct Pending {
    /// The whole list is read again.
    all: bool,
    /// These repositories' lines are read again.
    some: BTreeSet<String>,
    first: Option<Instant>,
    last: Option<Instant>,
    stopped: bool,
}

struct Inner {
    root: PathBuf,
    repos: Mutex<Vec<Summary>>,
    pending: Mutex<Pending>,
    wake: Condvar,
    told: Box<Told>,
}

/// A project's repositories, watched until this is let go of.
pub(crate) struct Census {
    inner: Arc<Inner>,
    _watch: Option<Watch>,
}

impl Drop for Census {
    fn drop(&mut self) {
        crate::lock(&self.inner.pending).stopped = true;
        self.inner.wake.notify_all();
    }
}

impl Census {
    /// The project at `root`'s repositories, read now, then watched; `told` hears the list
    /// each time it changes, on the census's thread.
    pub(crate) fn open(root: &Path, told: impl Fn(&[Summary]) + Send + Sync + 'static) -> Self {
        let root = root.canonicalize().unwrap_or_else(|_| root.to_path_buf());
        let inner = Arc::new(Inner {
            repos: Mutex::new(survey(&root)),
            root: root.clone(),
            pending: Mutex::default(),
            wake: Condvar::new(),
            told: Box::new(told),
        });
        let heard = Arc::downgrade(&inner);
        let watch = Watch::subtree(&root, move |change| {
            if let Some(inner) = Weak::upgrade(&heard) {
                inner.heard(&change);
            }
        });
        let watch = (watch.inspect_err(|why| {
            log::warn!(
                "git: {}'s repositories are not watched: {why}",
                root.display()
            );
        }))
        .ok();
        let working = Arc::clone(&inner);
        let started = std::thread::Builder::new()
            .name("git-census".into())
            .spawn(move || working.work());
        if let Err(why) = started {
            log::warn!(
                "git: {}'s repositories have no worker: {why}",
                root.display()
            );
        }
        Self {
            inner,
            _watch: watch,
        }
    }

    /// The repositories as last read.
    pub(crate) fn repos(&self) -> Vec<Summary> {
        crate::lock(&self.inner.repos).clone()
    }

    /// Repository `folder`'s branch and count as its own read found them, newer than the
    /// census's: kept, and told when they changed.
    pub(crate) fn seen(&self, folder: &str, branch: Option<String>, changes: usize) {
        let mut repos = crate::lock(&self.inner.repos);
        let Some(repo) = repos.iter_mut().find(|repo| repo.folder == folder) else {
            return;
        };
        if repo.branch == branch && repo.changes == changes {
            return;
        }
        repo.branch = branch;
        repo.changes = changes;
        let list = repos.clone();
        drop(repos);
        (self.inner.told)(&list);
    }
}

impl Inner {
    /// The watch heard `change` under the root.
    fn heard(&self, change: &Change) {
        let (all, some) = match change {
            Change::All => (true, BTreeSet::new()),
            Change::Dirs(paths) | Change::Paths(paths) => {
                let known: Vec<String> = (crate::lock(&self.repos).iter())
                    .map(|repo| repo.folder.clone())
                    .collect();
                let mut some = BTreeSet::new();
                let mut all = false;
                for path in paths {
                    let Some(rel) = path.strip_prefix(&self.root).ok().and_then(Path::to_str)
                    else {
                        continue;
                    };
                    match meant(&self.root, rel, &known) {
                        Meant::Nothing => {}
                        Meant::All => all = true,
                        Meant::One(folder) => drop(some.insert(folder)),
                    }
                }
                (all, some)
            }
        };
        if !all && some.is_empty() {
            return;
        }
        let mut pending = crate::lock(&self.pending);
        pending.all |= all;
        pending.some.extend(some);
        let now = Instant::now();
        pending.first.get_or_insert(now);
        pending.last = Some(now);
        drop(pending);
        self.wake.notify_all();
    }

    /// The thread: each settled burst read, until the census is let go of.
    fn work(&self) {
        loop {
            let mut pending = crate::lock(&self.pending);
            let (all, some) = loop {
                if pending.stopped {
                    return;
                }
                let (first, last) = (pending.first, pending.last);
                let (Some(first), Some(last)) = (first, last) else {
                    pending = (self.wake.wait(pending))
                        .unwrap_or_else(std::sync::PoisonError::into_inner);
                    continue;
                };
                let due = (last + SETTLE).min(first + SETTLE_MOST);
                let left = due.saturating_duration_since(Instant::now());
                if left.is_zero() {
                    pending.first = None;
                    pending.last = None;
                    break (
                        std::mem::take(&mut pending.all),
                        std::mem::take(&mut pending.some),
                    );
                }
                pending = crate::wait_timeout(&self.wake, pending, left);
            };
            drop(pending);
            self.read(all, &some);
        }
    }

    /// The list read again: whole, or the lines of `some`.
    fn read(&self, all: bool, some: &BTreeSet<String>) {
        let list = if all {
            survey(&self.root)
        } else {
            let mut list = crate::lock(&self.repos).clone();
            for repo in list.iter_mut().filter(|repo| some.contains(&repo.folder)) {
                if let Some(read) = summary(&self.root, &repo.folder) {
                    *repo = read;
                }
            }
            list
        };
        let mut repos = crate::lock(&self.repos);
        if *repos == list {
            return;
        }
        repos.clone_from(&list);
        drop(repos);
        (self.told)(&list);
    }
}

/// What a change at `rel` under the project means to its list.
#[derive(Debug, PartialEq, Eq)]
pub(super) enum Meant {
    Nothing,
    /// A repository came or went: the list is read again whole.
    All,
    /// This repository's line is read again.
    One(String),
}

/// What a change at `rel` (under the project at `root`) means, `known` being the repositories'
/// folders as last read.
pub(super) fn meant(root: &Path, rel: &str, known: &[String]) -> Meant {
    let parts: Vec<&str> = rel.split('/').collect();
    if let Some(at) = parts.iter().position(|part| *part == ".git") {
        let folder = parts[..at].join("/");
        let here = nested::is_repo(&root.join(&folder));
        let listed = known.contains(&folder);
        if at <= DEPTH && here != listed && !parts[..at].iter().any(|part| quiet(part)) {
            return Meant::All;
        }
        // Inside a repository's own folder: its index and refs change its line.
        let inside = parts[at + 1..].join("/");
        return match listed && matters(&inside) {
            true => Meant::One(folder),
            false => Meant::Nothing,
        };
    }
    if parts.iter().any(|part| quiet(part)) {
        return Meant::Nothing;
    }
    let holds = |folder: &&String| {
        folder.is_empty() || rel == folder.as_str() || rel.starts_with(&format!("{folder}/"))
    };
    match known.iter().filter(holds).max_by_key(|folder| folder.len()) {
        Some(folder) => Meant::One(folder.clone()),
        None => Meant::Nothing,
    }
}

/// Whether a part's changes are a tool's or the system's, never the person's.
fn quiet(part: &str) -> bool {
    QUIET.contains(&part) || (part.starts_with('.') && part != ".gitignore")
}

/// Whether a change at `inside` (under a repository's `.git`) changes what its line says.
fn matters(inside: &str) -> bool {
    inside == "index" || inside == "HEAD" || inside.starts_with("refs/")
}
