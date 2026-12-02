//! One worker per project, the one way its Git is read and changed: operations one at a time in
//! the order they came, a read after each, and reads as the disk changes (one at a time; one
//! heard while another runs makes one more after it, 300 ms after the last change heard). Each
//! snapshot is told to whoever listens, numbered so an older one is never shown over a newer.
//!
//! A project's worker and its watch live while something holds its [`Repo`]: the side while
//! its Git view is in sight, each diff tab of the project while it is open. The first holder
//! starts them, the last one let go ends them.

use std::collections::{BTreeMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex, Weak};
use std::time::{Duration, Instant};

use crate::files::{Change, Watch};

use super::act::{self, Act};
use super::filter::{self, Heard};
use super::read;
use super::state::{Failure, Picture, Snapshot};

/// A read waits this long after the last change heard, so a burst is read once...
const SETTLE: Duration = Duration::from_millis(300);
/// ...but never longer than this after the first, so a stream of changes is still shown.
const SETTLE_MOST: Duration = Duration::from_secs(2);
/// Operations waiting, at most: more than a person asks at once.
const WAITING: usize = 32;

type Listener = dyn Fn(&Snapshot) + Send + Sync;

/// When a read is due.
#[derive(Clone, Copy)]
struct Due {
    first: Instant,
    last: Instant,
    settle: bool,
}

impl Due {
    fn at(self) -> Instant {
        match self.settle {
            true => (self.last + SETTLE).min(self.first + SETTLE_MOST),
            false => self.first,
        }
    }
}

/// What waits for the worker.
#[derive(Default)]
struct Work {
    acts: VecDeque<Act>,
    read: Option<Due>,
    /// What Git ignores is to be read again first.
    ignores: bool,
    stopped: bool,
    seq: u64,
    /// The last operation's failure, told until the next operation.
    error: Option<Failure>,
}

struct Inner {
    root: PathBuf,
    picture: Picture,
    work: Mutex<Work>,
    wake: Condvar,
    listeners: Mutex<Vec<(u64, Arc<Listener>)>>,
    next: AtomicU64,
    last: Mutex<Option<Arc<Snapshot>>>,
    /// What Git ignores under the root, read by the watch's own thread.
    ignored: Mutex<Vec<String>>,
}

/// What holders share: the worker's state and the watch, let go of with the last holder.
struct Handle {
    inner: Arc<Inner>,
    _watch: Option<Watch>,
}

impl Drop for Handle {
    fn drop(&mut self) {
        crate::lock(&self.inner.work).stopped = true;
        self.inner.wake.notify_all();
    }
}

/// A project's Git, held.
#[derive(Clone)]
pub(crate) struct Repo(Arc<Handle>);

/// The workers alive, by their project's real folder.
static REPOS: Mutex<BTreeMap<PathBuf, Weak<Handle>>> = Mutex::new(BTreeMap::new());

impl Repo {
    /// The project at `root`'s Git: its worker, started now when nothing held it, with a first
    /// read under way.
    pub(crate) fn open(root: &Path, picture: Picture) -> Self {
        let root = root.canonicalize().unwrap_or_else(|_| root.to_path_buf());
        let mut repos = crate::lock(&REPOS);
        repos.retain(|_, held| held.strong_count() > 0);
        if let Some(held) = repos.get(&root).and_then(Weak::upgrade) {
            return Self(held);
        }
        let inner = Arc::new(Inner {
            root: root.clone(),
            picture,
            work: Mutex::new(Work {
                read: Some(Due::now(false)),
                ignores: true,
                ..Work::default()
            }),
            wake: Condvar::new(),
            listeners: Mutex::default(),
            next: AtomicU64::new(1),
            last: Mutex::default(),
            ignored: Mutex::default(),
        });
        let heard = Arc::downgrade(&inner);
        let watch = Watch::subtree(&root, move |change| {
            if let Some(inner) = heard.upgrade() {
                inner.heard(&change);
            }
        });
        let watch = (watch
            .inspect_err(|why| log::warn!("git: {} is not watched: {why}", root.display())))
        .ok();
        let working = Arc::clone(&inner);
        let started = std::thread::Builder::new()
            .name("git".into())
            .spawn(move || working.work());
        if let Err(why) = started {
            log::warn!("git: {} has no worker: {why}", root.display());
        }
        let handle = Arc::new(Handle {
            inner,
            _watch: watch,
        });
        repos.insert(root, Arc::downgrade(&handle));
        Self(handle)
    }

    /// The project's folder, as it really is.
    pub(crate) fn root(&self) -> &Path {
        &self.0.inner.root
    }

    /// The last snapshot, once there was a read.
    pub(crate) fn last(&self) -> Option<Arc<Snapshot>> {
        crate::lock(&self.0.inner.last).clone()
    }

    /// Read now, not after a settle.
    pub(crate) fn refresh(&self) {
        let inner = &self.0.inner;
        crate::lock(&inner.work).read = Some(Due::now(false));
        inner.wake.notify_all();
    }

    /// `act` done after what waits before it, then a read.
    pub(crate) fn act(&self, act: Act) {
        let inner = &self.0.inner;
        let mut work = crate::lock(&inner.work);
        if work.acts.len() >= WAITING {
            log::warn!("git: an operation was dropped: too many wait");
            return;
        }
        work.acts.push_back(act);
        drop(work);
        inner.wake.notify_all();
    }

    /// `heard` told every snapshot from now on, on the worker's thread, until the
    /// [`Listening`] is let go of.
    pub(crate) fn listen(&self, heard: impl Fn(&Snapshot) + Send + Sync + 'static) -> Listening {
        let inner = &self.0.inner;
        let id = inner.next.fetch_add(1, Ordering::Relaxed);
        crate::lock(&inner.listeners).push((id, Arc::new(heard)));
        Listening {
            inner: Arc::downgrade(inner),
            id,
        }
    }
}

/// A listener of a project's snapshots, told until this is dropped.
pub(crate) struct Listening {
    inner: Weak<Inner>,
    id: u64,
}

impl Drop for Listening {
    fn drop(&mut self) {
        if let Some(inner) = self.inner.upgrade() {
            crate::lock(&inner.listeners).retain(|(id, _)| *id != self.id);
        }
    }
}

impl Due {
    fn now(settle: bool) -> Self {
        let now = Instant::now();
        Self {
            first: now,
            last: now,
            settle,
        }
    }
}

/// What the worker does next.
enum Next {
    Act(Act),
    Read { ignores: bool },
}

impl Inner {
    /// The watch heard `change` under the root: a read is due once it settles, if it matters.
    fn heard(&self, change: &Change) {
        let mut meant = Heard::Nothing;
        match change {
            Change::All => meant = Heard::Ignores,
            Change::Dirs(paths) | Change::Paths(paths) => {
                let ignored = crate::lock(&self.ignored);
                for path in paths {
                    let Some(rel) = path.strip_prefix(&self.root).ok().and_then(Path::to_str)
                    else {
                        continue;
                    };
                    match filter::heard(rel, &ignored) {
                        Heard::Nothing => {}
                        Heard::Change if meant == Heard::Nothing => meant = Heard::Change,
                        Heard::Change => {}
                        Heard::Ignores => meant = Heard::Ignores,
                    }
                }
            }
        }
        if meant == Heard::Nothing {
            return;
        }
        let mut work = crate::lock(&self.work);
        work.ignores |= meant == Heard::Ignores;
        let now = Instant::now();
        work.read = Some(match work.read {
            Some(due) => Due {
                last: now,
                settle: due.settle,
                ..due
            },
            None => Due::now(true),
        });
        drop(work);
        self.wake.notify_all();
    }

    /// The worker: what waits, one at a time, until the last holder lets go.
    fn work(&self) {
        while let Some(next) = self.next() {
            match next {
                Next::Act(act) => self.act(act),
                Next::Read { ignores } => {
                    if ignores {
                        *crate::lock(&self.ignored) = read::ignored(&self.root);
                    }
                    self.read();
                }
            }
        }
    }

    /// What is next, waited for; none once stopped.
    fn next(&self) -> Option<Next> {
        let mut work = crate::lock(&self.work);
        loop {
            if work.stopped {
                return None;
            }
            if let Some(act) = work.acts.pop_front() {
                return Some(Next::Act(act));
            }
            let Some(due) = work.read else {
                work = self
                    .wake
                    .wait(work)
                    .unwrap_or_else(std::sync::PoisonError::into_inner);
                continue;
            };
            let left = due.at().saturating_duration_since(Instant::now());
            if left.is_zero() {
                work.read = None;
                let ignores = std::mem::take(&mut work.ignores);
                return Some(Next::Read { ignores });
            }
            work = crate::wait_timeout(&self.wake, work, left);
        }
    }

    /// `act` done: the side shown it busy meanwhile, then a read.
    fn act(&self, act: Act) {
        let last = crate::lock(&self.last).clone();
        let last = match last {
            Some(last) => last,
            None => Arc::new(read::snapshot(&self.root, self.picture, 0)),
        };
        let mut busy = (*last).clone();
        busy.state.busy = Some(act.busy());
        busy.state.error = None;
        crate::lock(&self.work).error = None;
        self.publish(busy);
        let done = act::act(&self.root, &last, act);
        crate::lock(&self.work).error = done.err();
        // The read after it is now; one already due is this one.
        crate::lock(&self.work).read = None;
        self.read();
    }

    fn read(&self) {
        let snap = read::snapshot(&self.root, self.picture, 0);
        self.publish(snap);
    }

    /// `snap` numbered, kept as the last, and told to every listener.
    fn publish(&self, mut snap: Snapshot) {
        {
            let mut work = crate::lock(&self.work);
            work.seq += 1;
            snap.state.seq = work.seq;
            if let Some(error) = &work.error {
                snap.state.error = Some(error.clone());
            }
        }
        let snap = Arc::new(snap);
        *crate::lock(&self.last) = Some(Arc::clone(&snap));
        let listeners: Vec<Arc<Listener>> = (crate::lock(&self.listeners).iter())
            .map(|(_, heard)| Arc::clone(heard))
            .collect();
        for heard in listeners {
            heard(&snap);
        }
    }
}

#[cfg(test)]
#[path = "repo_tests.rs"]
mod tests;
