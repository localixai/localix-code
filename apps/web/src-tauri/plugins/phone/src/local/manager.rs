//! The servers on this phone while the app runs: each one's phase, its install's progress and its
//! running `localixd serve`, told to the page as each changes (`local://server`), and the
//! foreground service kept on while any server is set up or runs. The records on disk are the
//! shelf's; this holds only what lives with the app's process.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager as _, Wry};

use super::bridge::{Bridge, Paths};
use super::held::{self, Held};
use super::plan::{Agent, Step};
use super::progress::Job;
use super::servers::{Record, Shelf};
use crate::update::offer::{Choice, Offer};

/// Where a server is.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Phase {
    /// Not running.
    #[default]
    Stopped,
    /// Its steps are being taken.
    Installing,
    /// `localixd serve` is starting.
    Starting,
    /// Listening on its port.
    Running,
    /// Asked to end.
    Stopping,
    /// A step or the server failed; `why` says how.
    Failed,
}

/// A server as the page reads it.
#[derive(Debug, Clone, Serialize)]
pub struct ServerView {
    /// Its id.
    pub id: String,
    /// What the person calls it.
    pub name: String,
    /// The agents put into it.
    pub agents: Vec<Agent>,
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
    /// What it holds (`versions.json`).
    pub versions: Held,
    /// What is newer for it.
    pub offer: Offer,
    /// Whether an update waits for it to be idle (no turn in flight).
    pub waiting: bool,
}

/// What lives with the app's process for one server.
#[derive(Debug, Default)]
pub struct Live {
    /// Where it is.
    pub phase: Phase,
    /// Its install, while one runs or after one failed.
    pub job: Option<Job>,
    /// The running serve's process group.
    pub pid: Option<u32>,
    /// Why it failed.
    pub why: Option<String>,
    /// What to do once the running serve has ended.
    pub then: Option<After>,
}

/// What follows a serve's end that was asked for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum After {
    /// Start it again (its keys changed).
    Start,
    /// Take every step again.
    Repair,
    /// Bring `choice` in, by a person's tap (`manual`) or on its own, then start again when
    /// `restart`.
    Update {
        /// What is brought in.
        choice: Choice,
        /// Whether a person asked.
        manual: bool,
        /// Whether it starts again after.
        restart: bool,
    },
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
    live: Mutex<HashMap<String, Live>>,
}

impl Manager {
    /// The servers kept under the app's files folder.
    pub fn new(app: AppHandle<Wry>, paths: Paths) -> Self {
        Self {
            watcher: super::watch::Watcher::start(app.clone()),
            app,
            shelf: Shelf::new(&PathBuf::from(&paths.files)),
            paths,
            live: Mutex::new(HashMap::new()),
        }
    }

    /// The live state, even after a thread that held it panicked.
    pub fn lock(&self) -> MutexGuard<'_, HashMap<String, Live>> {
        self.live
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    /// The Kotlin side.
    pub fn bridge(&self) -> tauri::State<'_, Bridge<Wry>> {
        self.app.state::<Bridge<Wry>>()
    }

    /// One server as the page reads it.
    pub fn view(&self, record: &Record) -> ServerView {
        let versions = held::read(&self.shelf.dir(&record.id));
        let offer = if self.shelf.has_system(&record.id) {
            crate::update::servers::offer_of(&versions, record)
        } else {
            Offer::default()
        };
        let live = self.lock();
        let here = live.get(&record.id);
        ServerView {
            id: record.id.clone(),
            name: record.name.clone(),
            agents: record.agents.iter().copied().collect(),
            port: record.port,
            phase: here.map_or(Phase::Stopped, |l| l.phase),
            why: here.and_then(|l| l.why.clone()),
            job: here.and_then(|l| l.job.clone()),
            installed: self.shelf.has_system(&record.id)
                && self.shelf.is_done(&record.id, Step::Setup),
            waiting: here.is_some_and(|l| {
                l.phase == Phase::Running && matches!(l.then, Some(After::Update { .. }))
            }),
            versions,
            offer,
        }
    }

    /// Every server as the page reads it.
    pub fn views(&self) -> Vec<ServerView> {
        self.shelf.list().iter().map(|r| self.view(r)).collect()
    }

    /// Changes one server's live state and tells the page; the service follows when `phase`
    /// changed.
    pub fn update(&self, id: &str, change: impl FnOnce(&mut Live)) {
        if self.update_quiet(id, change) {
            self.keep_alive();
        }
    }

    /// Changes one server's live state and tells the page without updating the foreground service;
    /// returns whether `phase` changed so a caller chaining another transition can call
    /// [`Self::keep_alive`] once the next phase is in place.
    pub fn update_quiet(&self, id: &str, change: impl FnOnce(&mut Live)) -> bool {
        let moved = {
            let mut live = self.lock();
            let entry = live.entry(id.to_owned()).or_default();
            let before = entry.phase;
            change(entry);
            entry.phase != before
        };
        self.tell(id);
        moved
    }

    /// Tells the page where one server is now.
    pub fn tell(&self, id: &str) {
        if let Some(record) = self.shelf.read(id) {
            drop(self.app.emit("local://server", self.view(&record)));
        }
    }

    /// Keeps the foreground service on, with its words, while any server is set up, runs, or stops
    /// for a chained restart/repair/update (so Android 12+ never sees a stop-then-start while the
    /// app is in the background).
    pub fn keep_alive(&self) {
        let (running, installing, restarting) = {
            let live = self.lock();
            let count = |phase: Phase| live.values().filter(|l| l.phase == phase).count();
            let restarting = live
                .values()
                .filter(|l| l.phase == Phase::Stopping && l.then.is_some())
                .count();
            (
                count(Phase::Running) + count(Phase::Starting),
                count(Phase::Installing),
                restarting,
            )
        };
        let text = match (running, installing, restarting) {
            (0, 0, 0) => None,
            (_, 0, _) if running > 0 => Some(if running == 1 {
                "Localix server running".to_owned()
            } else {
                format!("{running} Localix servers running")
            }),
            (0, 0, _) => Some("Restarting a Localix server".to_owned()),
            _ => Some("Setting up a Localix server".to_owned()),
        };
        drop(self.bridge().keep(text.as_deref()));
    }
}
