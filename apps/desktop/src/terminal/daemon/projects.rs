//! The person's projects that localixd keeps for every client of the machine
//! (`_ai.localix/projects/*`), over the same connection as its terminals: the list read, heard
//! after any client's change, and the one project the window shows held open there, so the daemon
//! keeps it warm and puts it first among the recent ones for the editor, the phone and the
//! browser too. What a project is (its root, the order, the bounds) is the daemon's alone.
//!
//! The project held is the last one asked for, whatever order the threads that asked run in:
//! each asks for it by name, then brings what the daemon holds to the last name asked, under
//! one guard. A connection made anew (the daemon restarted) holds it again, and the list is read
//! again for what hears it.

use std::sync::Arc;

use super::Client;
use super::wire::{
    self, Project, ProjectsChangedNotification, ProjectsCloseParams, ProjectsListResult,
    ProjectsOpenParams, ProjectsOpenResult,
};
use crate::lock;

/// What hears the projects as localixd tells them after a change, and as they are read again
/// once a lost connection is made anew.
pub type ProjectsHearer = Arc<dyn Fn(&[Project]) + Send + Sync>;

/// What the client knows of the projects: who hears them, the root the window asks to hold and
/// the one the daemon holds for this connection, each read and set under a short guard; and the
/// guard one settling holds while it asks the daemon, so two never interleave.
#[derive(Default)]
pub(super) struct Held {
    state: std::sync::Mutex<State>,
    settling: std::sync::Mutex<()>,
}

#[derive(Default)]
struct State {
    hearer: Option<ProjectsHearer>,
    wanted: Option<String>,
    held: Option<String>,
}

impl Held {
    fn state(&self) -> std::sync::MutexGuard<'_, State> {
        lock(&self.state)
    }

    /// The projects localixd told after a change, handed to what hears them.
    pub(super) fn told(&self, changed: &ProjectsChangedNotification) {
        // Cloned out: the hearer runs with no guard held.
        let hearer = self.state().hearer.clone();
        if let Some(hearer) = hearer {
            hearer(&changed.projects);
        }
    }
}

impl Client {
    /// Every project localixd keeps, read now; from then on `hearer` is given them after each
    /// change of any client's (`projects/changed`) and as they are read again on a connection
    /// made anew.
    pub fn hear_projects(&self, hearer: ProjectsHearer) -> Result<Vec<Project>, String> {
        self.projects_held().state().hearer = Some(hearer);
        self.projects()
    }

    /// Every project localixd keeps, in its order.
    pub fn projects(&self) -> Result<Vec<Project>, String> {
        let said = self.call(wire::PROJECTS_LIST, &serde_json::json!({}))?;
        let read: ProjectsListResult = serde_json::from_value(said)
            .map_err(|why| format!("localixd's projects do not read: {why}"))?;
        Ok(read.projects)
    }

    /// The folder the window shows, held open in localixd from now on, in place of the one held
    /// before; blocking, so asked off the window's thread.
    pub fn hold_project(&self, folder: &str) {
        self.projects_held().state().wanted = Some(folder.to_owned());
        self.settle_projects();
    }

    /// What the daemon holds brought to the last folder asked for: the one before let go, then
    /// that one opened. A refusal is logged, and the folder is held no more.
    pub(super) fn settle_projects(&self) {
        let _settling = lock(&self.projects_held().settling);
        let (before, wanted) = {
            let state = self.projects_held().state();
            if state.held == state.wanted {
                return;
            }
            (state.held.clone(), state.wanted.clone())
        };
        if let Some(before) = before {
            let params = ProjectsCloseParams {
                path: before,
                meta: None,
                extra: std::collections::BTreeMap::new(),
            };
            self.tell(wire::PROJECTS_CLOSE, &params);
            self.projects_held().state().held = None;
        }
        let Some(folder) = wanted else {
            return;
        };
        let params = ProjectsOpenParams {
            path: folder.clone(),
            meta: None,
            extra: std::collections::BTreeMap::new(),
        };
        // Asked with no guard of the state held: the reader hands on what the daemon tells
        // meanwhile.
        let opened = self.call(wire::PROJECTS_OPEN, &params).and_then(|said| {
            serde_json::from_value::<ProjectsOpenResult>(said)
                .map_err(|why| format!("localixd's project does not read: {why}"))
        });
        match opened {
            Ok(_) => self.projects_held().state().held = Some(folder),
            Err(why) => log::warn!("localixd did not open {folder} as a project: {why}"),
        }
    }

    /// The project `folder` is in, as localixd finds it (the nearest repository at or above it,
    /// never above the person's home, links followed), put on its list as opened now and let go
    /// at once unless it is the one the window holds: what the person opened, or the app's
    /// recent projects carried to the daemon. Returns that project's root. A folder it refuses
    /// (no longer there) is said why.
    pub fn remember_project(&self, folder: &str) -> Result<String, String> {
        let _settling = lock(&self.projects_held().settling);
        let params = ProjectsOpenParams {
            path: folder.to_owned(),
            meta: None,
            extra: std::collections::BTreeMap::new(),
        };
        let said = self.call(wire::PROJECTS_OPEN, &params)?;
        let opened = serde_json::from_value::<ProjectsOpenResult>(said)
            .map_err(|why| format!("localixd's project does not read: {why}"))?;
        let root = opened.project.path;
        let held = self.projects_held().state().held.as_deref() == Some(root.as_str());
        if !held {
            let params = ProjectsCloseParams {
                path: root.clone(),
                meta: None,
                extra: std::collections::BTreeMap::new(),
            };
            self.tell(wire::PROJECTS_CLOSE, &params);
        }
        Ok(root)
    }

    /// A connection made anew: the folder held again (the daemon let go of the old one's) and
    /// the list read again for what hears it, so a change made while it was away is not missed.
    pub(super) fn projects_again(&self) {
        let hearer = {
            let mut state = self.projects_held().state();
            state.held = None;
            state.hearer.clone()
        };
        self.settle_projects();
        if let Some(hearer) = hearer {
            match self.projects() {
                Ok(projects) => hearer(&projects),
                // The last list read stays what the app shows until one is reached again.
                Err(why) => log::warn!("localixd's projects were not read again: {why}"),
            }
        }
    }

    /// Whether anything of the projects needs the connection made anew after it ended.
    pub(super) fn projects_wanted(&self) -> bool {
        let state = self.projects_held().state();
        state.hearer.is_some() || state.wanted.is_some()
    }
}

#[cfg(test)]
#[path = "projects_tests.rs"]
mod tests;
