//! A folder's status carried out: its parts, each a git run or two, side by side, and the lines of
//! the files git does not track yet, which `git diff --numstat` never lists. Those are read from
//! the files themselves, within bounds (S6), since a tree of thousands of new files (a build,
//! unpacked packages) is read again at every settled change.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use localixd_contracts::ext::files::Root;
use localixd_contracts::ext::git::{GitFile, GitLines, GitState, GitStatusResult};
use localixd_core::GitFailure;
use localixd_files::bounded::READ_DEADLINE;
use localixd_git::{Asking, Op, Parts, Said, Step, joined, status, untracked_lines};

use super::GitShell;

/// How many new files are read at most, the first ones as git lists them.
const FILES_MOST: usize = 200;
/// The largest new file whose lines are counted.
const BYTES_MOST: u64 = 1024 * 1024;
/// How much is read of all of them together: a person waits on a status, and it is asked often.
const ALL_BYTES_MOST: u64 = 16 * BYTES_MOST;

impl GitShell {
    /// The status of the folder at `root`, its parts run side by side, then joined: as long as the
    /// slowest part takes. The lines of new files, which git does not count, are read once the
    /// files are known.
    pub(super) async fn status(
        &self,
        root: &Root,
        asking: Asking,
    ) -> Result<GitStatusResult, GitFailure> {
        let Parts {
            files,
            staged,
            changed,
            ignored,
            underway,
            pushing,
        } = status(root, &self.hide, asking);
        let files = async {
            let files = self.drive(files).await?;
            let new = if asking.counts {
                new_lines(root, &files).await
            } else {
                BTreeMap::new()
            };
            Ok::<_, GitFailure>((files, new))
        };
        let (files, staged, changed, ignored, underway, pushing) = tokio::join!(
            files,
            self.asked(staged),
            self.asked(changed),
            self.asked(ignored),
            self.drive(underway),
            self.drive(pushing),
        );
        let (files, new) = files?;
        let mut status = joined(Said {
            files,
            staged: staged?,
            changed: changed?,
            ignored: ignored?.flatten(),
            underway: underway?,
            pushing: pushing?,
        });
        told(&mut status, new);
        Ok(status)
    }

    /// A part driven when it was asked for.
    async fn asked<O: Op>(&self, step: Option<Step<O>>) -> Result<Option<O::Output>, GitFailure> {
        match step {
            Some(step) => self.drive(step).await.map(Some),
            None => Ok(None),
        }
    }
}

/// The lines of the first [`FILES_MOST`] untracked files of `status`, whose paths are under
/// `root`, by path. A file larger than [`BYTES_MOST`] or than what is left of [`ALL_BYTES_MOST`], a
/// binary one, a link and one that cannot be read has none, and none has any when the folder does
/// not answer in time.
async fn new_lines(root: &Root, status: &GitStatusResult) -> BTreeMap<String, GitLines> {
    let paths: Vec<String> = (status.files.iter())
        .filter(|file| is_new(file))
        .take(FILES_MOST)
        .map(|file| file.path.clone())
        .collect();
    if paths.is_empty() {
        return BTreeMap::new();
    }
    let root = PathBuf::from(root.as_str());
    localixd_fs::bounded_stop(READ_DEADLINE, move |stop| Ok(counted(&root, paths, &stop)))
        .await
        .unwrap_or_default()
}

/// Each new file of `status` given its lines of `lines`. A file taken out of the index and left on
/// the disk is there twice, as deleted and as new: the lines are the new one's.
fn told(status: &mut GitStatusResult, mut lines: BTreeMap<String, GitLines>) {
    for file in status.files.iter_mut().filter(|file| is_new(file)) {
        file.changed = lines.remove(&file.path);
    }
}

fn is_new(file: &GitFile) -> bool {
    file.worktree == GitState::Untracked
}

/// The lines of each of `paths` that has any, until `stop` is set.
fn counted(root: &Path, paths: Vec<String>, stop: &AtomicBool) -> BTreeMap<String, GitLines> {
    let mut left = ALL_BYTES_MOST;
    (paths.into_iter())
        .take_while(|_path| !stop.load(Ordering::Acquire))
        .filter_map(|path| {
            let lines = lines_of(&root.join(&path), &mut left)?;
            Some((path, lines))
        })
        .collect()
}

/// The lines of the file at `path`, no link followed, its size taken from what is `left` to read;
/// one too large is not read.
fn lines_of(path: &Path, left: &mut u64) -> Option<GitLines> {
    let size = localixd_fs::tree::read_slice(path, 0, 0).ok()?.size;
    if size > BYTES_MOST {
        return None;
    }
    *left = left.checked_sub(size)?;
    let read = localixd_fs::tree::read_slice(path, 0, size).ok()?;
    untracked_lines(&read.bytes)
}
