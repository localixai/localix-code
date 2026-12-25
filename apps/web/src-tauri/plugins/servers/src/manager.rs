//! The servers on this phone while the app runs: each one's phase, its install's progress and its
//! running `localixd serve`, told to the page as each changes (`servers://changed`), and the
//! foreground service kept on while anything of any server runs. The records on disk are the
//! shelf's; where each server is, how it moves and what the service says of it are
//! [`live`](super::live)'s.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard, PoisonError};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager as _, Wry};

use super::bridge::{Bridge, Paths};
use super::held::{self, Held};
use super::live::{Fleet, Live, Phase};
use super::plan::Step;
use super::progress::Job;
use super::servers::{Record, Shelf};

/// A server as the page reads it.
#[derive(Debug, Clone, Serialize)]
pub struct ServerView {
    /// Its id.
    pub id: String,
    /// What the person calls it.
    pub name: String,
    /// The port it listens on, or last did.
    pub port: Option<u16>,
    /// Where it is.
    pub phase: Phase,
    /// Why it failed, when it did.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub why: Option<String>,
    /// The steps being taken, or the last ones when they failed.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub job: Option<Job>,
    /// Whether its system, localixd and its access are in place.
    pub installed: bool,
    /// The versions it holds.
    pub versions: Held,
}

/// Every server and the app's handles.
pub struct Manager {
    /// The app, for its events and the Kotlin side.
    pub app: AppHandle<Wry>,
    /// The records on disk.
    pub shelf: Shelf,
    /// The app's folders.
    pub paths: Paths,
    /// The opener folders' watch, when the phone gives inotify.
    pub watcher: Option<std::sync::Arc<super::watch::Watcher>>,
    /// Where each server is.
    pub fleet: Fleet,
    /// Held while the service is told, so the last word it hears is of the latest state.
    telling: Mutex<()>,
}

impl Manager {
    /// The servers kept under the app's files folder.
    pub fn new(app: AppHandle<Wry>, paths: Paths) -> Self {
        Self {
            watcher: super::watch::Watcher::start(app.clone()),
            app,
            shelf: Shelf::new(&PathBuf::from(&paths.files)),
            paths,
            fleet: Fleet::default(),
            telling: Mutex::default(),
        }
    }

    /// The servers' live state.
    pub fn lock(&self) -> MutexGuard<'_, HashMap<String, Live>> {
        self.fleet.lock()
    }

    /// The Kotlin side.
    pub fn bridge(&self) -> tauri::State<'_, Bridge<Wry>> {
        self.app.state::<Bridge<Wry>>()
    }

    /// One server as the page reads it.
    pub fn view(&self, record: &Record) -> ServerView {
        let versions = held::read(&self.shelf.dir(&record.id));
        let live = self.lock();
        let here = live.get(&record.id);
        ServerView {
            id: record.id.clone(),
            name: record.name.clone(),
            port: record.port,
            phase: here.map_or(Phase::Stopped, Live::shown),
            why: here.and_then(|l| l.why.clone()),
            job: here.and_then(|l| l.job.clone()),
            installed: self.shelf.is_done(&record.id, Step::Setup),
            versions,
        }
    }

    /// Every server as the page reads it.
    pub fn views(&self) -> Vec<ServerView> {
        self.shelf.list().iter().map(|r| self.view(r)).collect()
    }

    /// Changes one server's live state and tells the page; the service follows when what it says
    /// may have moved. What `change` gave, or none when the server has no live state.
    pub fn update<T>(&self, id: &str, change: impl FnOnce(&mut Live) -> T) -> Option<T> {
        let (gave, moved) = self.update_quiet(id, change)?;
        if moved {
            self.keep_alive();
        }
        Some(gave)
    }

    /// Changes one server's live state and tells the page without updating the foreground service;
    /// says whether what the service says may have moved, so a caller chaining another transition
    /// can call [`Self::keep_alive`] once that is in place.
    pub fn update_quiet<T>(
        &self,
        id: &str,
        change: impl FnOnce(&mut Live) -> T,
    ) -> Option<(T, bool)> {
        let changed = self.fleet.change(id, change);
        self.tell(id);
        changed
    }

    /// Tells the page where one server is now.
    pub fn tell(&self, id: &str) {
        if let Some(record) = self.shelf.read(id) {
            drop(self.app.emit("servers://changed", self.view(&record)));
        }
    }

    /// Tells the foreground service what it says now ([`Fleet::service`]), or lets it go.
    pub fn keep_alive(&self) {
        let _telling = self.telling.lock().unwrap_or_else(PoisonError::into_inner);
        drop(self.bridge().keep(self.fleet.service().as_ref()));
    }
}
