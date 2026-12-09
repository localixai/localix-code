//! A project's list of repositories kept true while its Git view is in sight: the project's
//! folder followed through localixd, a folder shallow enough to hold a new repository changed
//! makes the list asked for again (and read again whole when it differs), and a change inside
//! one repository reads that one's line again. Reads wait for a burst of changes to settle, one
//! at a time on a thread of the census's own, and the list is told whoever made the census
//! after each.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex, Weak};
use std::time::{Duration, Instant};

use super::super::nested::DEPTH;
use super::super::port::{Daemon, Watching, daemon};
use super::{Summary, listed, summary, survey};

/// A read waits this long after the last change heard...
const SETTLE: Duration = Duration::from_millis(500);
/// ...but never longer than this after the first.
const SETTLE_MOST: Duration = Duration::from_secs(3);
/// Folders whose changes are a tool's, never a repository's.
const QUIET: [&str; 2] = ["node_modules", "target"];

type Told = dyn Fn(&[Summary]) + Send + Sync;

/// What waits to be read.
#[derive(Default)]
struct Pending {
    /// The list is asked for again.
    list: bool,
    /// These repositories' lines are read again.
    some: BTreeSet<String>,
    first: Option<Instant>,
    last: Option<Instant>,
    stopped: bool,
}

struct Inner {
    root: PathBuf,
    daemon: Arc<dyn Daemon>,
    repos: Mutex<Vec<Summary>>,
    pending: Mutex<Pending>,
    wake: Condvar,
    told: Box<Told>,
}

/// A project's repositories, followed until this is let go of.
pub(crate) struct Census {
    inner: Arc<Inner>,
    _watch: Option<Watching>,
}

impl Drop for Census {
    fn drop(&mut self) {
        crate::lock(&self.inner.pending).stopped = true;
        self.inner.wake.notify_all();
    }
}

impl Census {
    /// The project at `root`'s repositories, read now, then followed; `told` hears the list
    /// each time it changes.
    pub(crate) fn open(root: &Path, told: impl Fn(&[Summary]) + Send + Sync + 'static) -> Self {
        Self::with(daemon(), root, told)
    }

    /// As [`Census::open`], asking `daemon`.
    pub(crate) fn with(
        daemon: Arc<dyn Daemon>,
        root: &Path,
        told: impl Fn(&[Summary]) + Send + Sync + 'static,
    ) -> Self {
        let root = root.canonicalize().unwrap_or_else(|_| root.to_path_buf());
        let inner = Arc::new(Inner {
            repos: Mutex::new(survey(&*daemon, &root)),
            root: root.clone(),
            daemon,
            pending: Mutex::default(),
            wake: Condvar::new(),
            told: Box::new(told),
        });
        let heard = Arc::downgrade(&inner);
        let watch = inner.daemon.watch(
            &root,
            Arc::new(move |dirs, _| {
                if let Some(inner) = Weak::upgrade(&heard) {
                    inner.heard(dirs);
                }
            }),
        );
        let watch = (watch.inspect_err(|why| {
            log::warn!(
                "git: {}'s repositories are not followed: {why}",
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

    /// The list as last read.
    pub(crate) fn repos(&self) -> Vec<Summary> {
        crate::lock(&self.inner.repos).clone()
    }

    /// What the view's own read of repository `folder` says, kept in the list: the line the
    /// view shows is never older than the view.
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
    /// The folders `dirs` under the root changed (none: anything may have).
    fn heard(&self, dirs: Option<&[String]>) {
        let known: Vec<String> = (crate::lock(&self.repos).iter())
            .map(|repo| repo.folder.clone())
            .collect();
        let (mut list, mut some) = (false, BTreeSet::new());
        match dirs {
            None => list = true,
            Some(dirs) => {
                for dir in dirs {
                    let meant = meant(dir, &known);
                    list |= meant.list;
                    some.extend(meant.line);
                }
            }
        }
        if !list && some.is_empty() {
            return;
        }
        let mut pending = crate::lock(&self.pending);
        pending.list |= list;
        pending.some.extend(some);
        let now = Instant::now();
        pending.first.get_or_insert(now);
        pending.last = Some(now);
        drop(pending);
        self.wake.notify_all();
    }

    /// The census's thread: each settled burst read, until let go of.
    fn work(&self) {
        loop {
            let mut pending = crate::lock(&self.pending);
            let (list, some) = loop {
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
                        std::mem::take(&mut pending.list),
                        std::mem::take(&mut pending.some),
                    );
                }
                pending = crate::wait_timeout(&self.wake, pending, left);
            };
            drop(pending);
            self.read(list, &some);
        }
    }

    /// The list read again: whole when localixd lists other repositories than it holds, else
    /// the lines of `some`.
    fn read(&self, list: bool, some: &BTreeSet<String>) {
        let known: Vec<String> = (crate::lock(&self.repos).iter())
            .map(|repo| repo.folder.clone())
            .collect();
        let folders = list.then(|| listed(&*self.daemon, &self.root));
        let list = match folders {
            Some(folders) if !same(&folders, &known) => survey(&*self.daemon, &self.root),
            _ => {
                let mut list = crate::lock(&self.repos).clone();
                for repo in list.iter_mut().filter(|repo| some.contains(&repo.folder)) {
                    if let Some(read) = summary(&*self.daemon, &self.root, &repo.folder) {
                        *repo = read;
                    }
                }
                list
            }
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

/// Whether `folders` localixd listed are the repositories `known` holds, the project's own
/// aside (listed always, held only when it is one).
fn same(folders: &[String], known: &[String]) -> bool {
    let nested = |list: &[String]| -> BTreeSet<String> {
        (list.iter())
            .filter(|folder| !folder.is_empty())
            .cloned()
            .collect()
    };
    nested(folders) == nested(known)
}

/// What a change of one folder means to the list.
#[derive(Debug, Default, PartialEq, Eq)]
pub(super) struct Meant {
    /// A repository may have come or gone: the list is asked for again.
    pub(super) list: bool,
    /// This repository's line is read again.
    pub(super) line: Option<String>,
}

/// What a change of folder `dir` (under the project, `""` itself) means, `known` being the
/// repositories' folders as last read.
pub(super) fn meant(dir: &str, known: &[String]) -> Meant {
    let parts: Vec<&str> = dir.split('/').filter(|part| !part.is_empty()).collect();
    if let Some(at) = parts.iter().position(|part| *part == ".git") {
        // Inside a repository's own folder: its index, head and refs change its line.
        let folder = parts[..at].join("/");
        let inside = parts.get(at + 1).copied();
        let line =
            (known.contains(&folder) && matches!(inside, None | Some("refs"))).then_some(folder);
        return Meant { list: false, line };
    }
    if parts.iter().any(|part| quiet(part)) {
        return Meant::default();
    }
    let holds = |folder: &&String| {
        folder.is_empty() || dir == folder.as_str() || dir.starts_with(&format!("{folder}/"))
    };
    Meant {
        // A folder this shallow may have gained or lost a repository of its own.
        list: parts.len() < DEPTH,
        line: known
            .iter()
            .filter(holds)
            .max_by_key(|folder| folder.len())
            .cloned(),
    }
}

/// Whether a part's changes are a tool's or the system's, never the person's.
fn quiet(part: &str) -> bool {
    QUIET.contains(&part) || part.starts_with('.')
}
