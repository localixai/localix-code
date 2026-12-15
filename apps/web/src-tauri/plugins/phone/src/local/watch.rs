//! The browser opener's other end: each server's opener folder watched by inotify (no polling).
//! A program in a server that opens a web address (an agent's sign-in, mostly) runs the opener,
//! which leaves the address in a file of that folder; the file's arrival wakes this thread, which
//! reads it once, removes it and hands a web address to the page (`local://open`), and the page
//! opens it through its one link opener in the phone's browser. Anything but `http(s)` is dropped.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use inotify::{EventMask, Inotify, WatchMask, Watches};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Wry};

use super::guest;

/// An address a server asked to open.
#[derive(Debug, Clone, Serialize)]
pub struct Opened {
    /// The server that asked.
    pub id: String,
    /// The web address.
    pub url: String,
}

/// The watched folders.
pub struct Watcher {
    watches: Mutex<Watches>,
    folders: Mutex<HashMap<i32, (String, PathBuf)>>,
}

impl Watcher {
    /// Starts the watch thread; `None` when the phone gives no inotify.
    pub fn start(app: AppHandle<Wry>) -> Option<Arc<Self>> {
        let mut inotify = Inotify::init().ok()?;
        let watcher = Arc::new(Self {
            watches: Mutex::new(inotify.watches()),
            folders: Mutex::new(HashMap::new()),
        });
        let seen = Arc::clone(&watcher);
        std::thread::spawn(move || {
            let mut buffer = [0u8; 4096];
            while let Ok(events) = inotify.read_events_blocking(&mut buffer) {
                for event in events {
                    if !event.mask.contains(EventMask::MOVED_TO) {
                        continue;
                    }
                    let Some(name) = event.name.map(|n| n.to_string_lossy().into_owned()) else {
                        continue;
                    };
                    let place = seen
                        .folders
                        .lock()
                        .ok()
                        .and_then(|f| f.get(&event.wd.get_watch_descriptor_id()).cloned());
                    if let Some((id, folder)) = place
                        && !name.starts_with('.')
                    {
                        hand(&app, &id, &folder.join(name));
                    }
                }
            }
        });
        Some(watcher)
    }

    /// Watches server `id`'s opener folder, inside its system at `root`.
    pub fn add(&self, id: &str, root: &Path) {
        let folder = root.join(guest::OPEN_DIR);
        if fs::create_dir_all(&folder).is_err() {
            return;
        }
        let Ok(mut watches) = self.watches.lock() else {
            return;
        };
        if let Ok(wd) = watches.add(&folder, WatchMask::MOVED_TO)
            && let Ok(mut folders) = self.folders.lock()
        {
            folders.insert(wd.get_watch_descriptor_id(), (id.to_owned(), folder));
        }
    }
}

/// Reads one address file, removes it, and hands a web address to the page.
fn hand(app: &AppHandle<Wry>, id: &str, file: &Path) {
    let text = fs::read_to_string(file).unwrap_or_default();
    drop(fs::remove_file(file));
    if let Some(url) = guest::opened(&text) {
        drop(app.emit(
            "local://open",
            Opened {
                id: id.to_owned(),
                url,
            },
        ));
    }
}
