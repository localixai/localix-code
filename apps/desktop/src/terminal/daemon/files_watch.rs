//! The roots the app follows through localixd (`_ai.localix/files/watch`): each hearer of a
//! root is told the folders under it that changed (`_ai.localix/files/changed`), however many
//! hear it, over one watch of the daemon's, asked for when the first hearer comes and let go of
//! when the last goes. On a connection made anew each root is watched again and every hearer
//! told to read everything again, since a change made while it was away is not known.

use std::collections::BTreeMap;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};

use serde_json::json;

use super::Client;
use super::wire::types::FilesChangedNotification;
use crate::lock;

const WATCH: &str = "_ai.localix/files/watch";
const UNWATCH: &str = "_ai.localix/files/unwatch";

/// Who hears a root's changes: the folders under it that changed, as paths from it (`""` the
/// root), or none when everything is to be read again (too much changed to say, the
/// connection was made anew, the daemon let the watch go); and whether the repository there
/// changed itself (its index, a ref, an operation begun or ended), which names no folder.
/// Called on the client's reader thread, so it only hands the news on.
pub type FilesHearer = Arc<dyn Fn(Option<&[String]>, bool) + Send + Sync>;

/// The roots followed, each with its hearers by number.
#[derive(Default)]
pub(super) struct Followed {
    roots: std::sync::Mutex<BTreeMap<String, BTreeMap<u64, FilesHearer>>>,
    next: AtomicU64,
}

impl Followed {
    /// `changed` handed to the hearers of its root.
    pub(super) fn told(&self, changed: &FilesChangedNotification) {
        let dropped = changed.dropped == Some(true);
        if dropped {
            log::warn!("localixd stopped watching {} to make room", changed.root);
        }
        let hearers: Vec<FilesHearer> = (lock(&self.roots).get(&changed.root))
            .map(|hearers| hearers.values().cloned().collect())
            .unwrap_or_default();
        let dirs = changed.dirs.as_deref().filter(|_| !dropped);
        // A notice that names no folder and no change of the repository says nothing.
        if dirs.is_some_and(<[String]>::is_empty) && !changed.git {
            return;
        }
        for hearer in hearers {
            hearer(dirs, changed.git);
        }
    }
}

/// A root heard while this lives.
pub struct FilesWatch {
    client: Client,
    root: String,
    id: u64,
}

impl Client {
    /// `root` followed, `hearer` told of its changes until the answer is dropped. Asks localixd
    /// the first time a root is followed, so it is called off the window's thread.
    ///
    /// # Errors
    /// Why localixd would not watch it, or could not be reached.
    pub fn watch_files(&self, root: &str, hearer: FilesHearer) -> Result<FilesWatch, String> {
        let followed = self.followed();
        let id = followed.next.fetch_add(1, Ordering::Relaxed);
        let first = {
            let mut roots = lock(&followed.roots);
            let hearers = roots.entry(root.to_owned()).or_default();
            hearers.insert(id, hearer);
            hearers.len() == 1
        };
        if first && let Err(why) = self.call(WATCH, &json!({ "root": root })) {
            self.unheard(root, id);
            return Err(why);
        }
        Ok(FilesWatch {
            client: self.clone(),
            root: root.to_owned(),
            id,
        })
    }

    /// On a connection made anew: each root followed is watched again and its hearers told to
    /// read everything again.
    pub(super) fn files_again(&self) {
        let roots: Vec<(String, Vec<FilesHearer>)> = (lock(&self.followed().roots).iter())
            .map(|(root, hearers)| (root.clone(), hearers.values().cloned().collect()))
            .collect();
        for (root, hearers) in roots {
            if let Err(why) = self.call(WATCH, &json!({ "root": root })) {
                log::warn!("localixd does not watch {root} again: {why}");
            }
            for hearer in hearers {
                hearer(None, true);
            }
        }
    }

    /// Whether any root is followed.
    pub(super) fn files_followed(&self) -> bool {
        !lock(&self.followed().roots).is_empty()
    }

    /// Hearer `id` of `root` let go of; the root, when it was the last, unwatched without
    /// waiting for the daemon's answer.
    fn unheard(&self, root: &str, id: u64) {
        let last = {
            let mut roots = lock(&self.followed().roots);
            let Some(hearers) = roots.get_mut(root) else {
                return;
            };
            hearers.remove(&id);
            let last = hearers.is_empty();
            if last {
                roots.remove(root);
            }
            last
        };
        if last {
            self.tell(UNWATCH, &json!({ "root": root }));
        }
    }
}

impl Drop for FilesWatch {
    fn drop(&mut self) {
        self.client.unheard(&self.root, self.id);
    }
}

#[cfg(test)]
#[path = "files_watch_tests.rs"]
mod tests;
