//! A stand-in for localixd's Git in the window's tests: statuses by folder, what each change
//! asked, a refusal to give the next change, and the folders' hearers to tell a change to. It
//! runs no git: what localixd itself does is tested in localixd.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;

use super::{Branch, Commit, Daemon, Doing, Heard, Patch, Refusal, Status, Watching, Why};
use crate::lock;

/// What the stand-in answers, and what it was asked.
#[derive(Default)]
pub(crate) struct Fake {
    /// Each folder's status; a folder with none is no repository.
    pub(crate) statuses: Mutex<BTreeMap<PathBuf, Status>>,
    pub(crate) branches: Mutex<Vec<Branch>>,
    pub(crate) commits: Mutex<Vec<Commit>>,
    /// Comparisons by path and whether staged.
    pub(crate) diffs: Mutex<BTreeMap<(String, bool), String>>,
    /// The repositories under any folder.
    pub(crate) repos: Mutex<Vec<String>>,
    pub(crate) patch: Mutex<Patch>,
    pub(crate) shown: Mutex<String>,
    /// The next change, patch or show is refused so.
    pub(crate) refuse: Mutex<Option<Refusal>>,
    /// Each change asked, with its folder.
    pub(crate) done: Mutex<Vec<(PathBuf, Doing)>>,
    /// Woken by each change asked.
    asking: Condvar,
    hearers: Mutex<Vec<(PathBuf, Heard)>>,
}

impl Fake {
    /// A stand-in, shared.
    pub(crate) fn new() -> Arc<Self> {
        Arc::default()
    }

    /// `root`'s status from now on.
    pub(crate) fn set(&self, root: &Path, status: Status) {
        lock(&self.statuses).insert(root.to_path_buf(), status);
    }

    /// The changes asked, in order.
    pub(crate) fn asked(&self) -> Vec<Doing> {
        lock(&self.done)
            .iter()
            .map(|(_, doing)| doing.clone())
            .collect()
    }

    /// The changes asked, once there are `count` of them or `most` has passed: a worker asks
    /// on its own thread.
    pub(crate) fn asked_by(&self, count: usize, most: Duration) -> Vec<Doing> {
        let done = lock(&self.done);
        let (done, _) = (self
            .asking
            .wait_timeout_while(done, most, |done| done.len() < count))
        .unwrap_or_else(std::sync::PoisonError::into_inner);
        done.iter().map(|(_, doing)| doing.clone()).collect()
    }

    /// Every hearer of `root` told that `dirs` changed, and with `git` the repository.
    pub(crate) fn tell(&self, root: &Path, dirs: Option<&[String]>, git: bool) {
        let hearers: Vec<Heard> = (lock(&self.hearers).iter())
            .filter(|(at, _)| at == root)
            .map(|(_, heard)| Arc::clone(heard))
            .collect();
        for heard in hearers {
            heard(dirs, git);
        }
    }

    /// What a folder with no status says.
    pub(crate) const NOT_A_REPOSITORY: &str = "no repository here";

    /// The refusal waiting for the next change, patch or show, if one is.
    fn refused(&self) -> Result<(), Refusal> {
        lock(&self.refuse).take().map_or(Ok(()), Err)
    }

    fn status_of(&self, root: &Path) -> Result<Status, Refusal> {
        (lock(&self.statuses).get(root).cloned())
            .ok_or_else(|| Refusal::new(Why::NotARepository, Self::NOT_A_REPOSITORY))
    }
}

impl Daemon for Fake {
    fn status(&self, root: &Path, full: bool) -> Result<Status, Refusal> {
        let mut status = self.status_of(root)?;
        if !full {
            status.ignored.clear();
            for file in &mut status.files {
                (file.staged, file.changed) = (None, None);
            }
        }
        Ok(status)
    }

    fn branches(&self, root: &Path) -> Result<Vec<Branch>, Refusal> {
        self.status_of(root)?;
        Ok(lock(&self.branches).clone())
    }

    fn log(&self, root: &Path, most: usize) -> Result<Vec<Commit>, Refusal> {
        self.status_of(root)?;
        Ok(lock(&self.commits).iter().take(most).cloned().collect())
    }

    fn diff(
        &self,
        root: &Path,
        path: &str,
        staged: bool,
        _: Option<&str>,
    ) -> Result<(String, bool), Refusal> {
        self.status_of(root)?;
        let diffs = lock(&self.diffs);
        Ok((
            diffs
                .get(&(path.to_owned(), staged))
                .cloned()
                .unwrap_or_default(),
            false,
        ))
    }

    fn change(&self, root: &Path, doing: &Doing) -> Result<(), Refusal> {
        lock(&self.done).push((root.to_path_buf(), doing.clone()));
        self.asking.notify_all();
        self.refused()
    }

    fn patch(&self, root: &Path, _: bool) -> Result<Patch, Refusal> {
        self.status_of(root)?;
        self.refused()?;
        Ok(lock(&self.patch).clone())
    }

    fn show(&self, root: &Path, _: &str) -> Result<(String, bool), Refusal> {
        self.status_of(root)?;
        self.refused()?;
        Ok((lock(&self.shown).clone(), false))
    }

    fn repositories(&self, _: &Path) -> Result<Vec<String>, Refusal> {
        Ok(lock(&self.repos).clone())
    }

    fn watch(&self, root: &Path, heard: Heard) -> Result<Watching, String> {
        lock(&self.hearers).push((root.to_path_buf(), heard));
        Ok(Box::new(()))
    }
}
