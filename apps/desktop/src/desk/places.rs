//! The window's projects as localixd keeps them for every client of the machine: the list the
//! switcher shows is the daemon's (the editor's, the phone's and the browser's recent projects
//! too), heard on a thread of its own from the app's opening on and after every change; and the
//! project the window shows is held open there, so the daemon keeps it warm and puts it first.
//! What a project is to the daemon (its root, the order, the bounds) is the daemon's alone; the
//! window keeps only its own rows of them (`projects.rs`: their tabs, boards and events).
//!
//! With no localixd here (a test build, or none installed), nothing is held and the switcher
//! lists the projects this run knows.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use super::Desk;
use crate::feed::{Entity, Op};
use crate::projects::{self, Project};
use crate::terminal::daemon::{Client, ProjectsHearer};

/// How many projects the switcher lists, the ones used last.
const PLACES: usize = 30;

/// The setting localixd keeps once the app's own recent projects were carried to it.
const CARRIED: &str = "desktop.projects-carried";

impl Desk {
    /// localixd's projects, read as the app opens and heard after every change of any client's,
    /// on a thread of their own: the switcher drawn again with each.
    pub fn hear_projects(&self) {
        let me = std::sync::Weak::clone(&self.me);
        let heard = std::thread::Builder::new()
            .name("localixd-projects".into())
            .spawn(move || {
                let Some(client) = daemon_here() else {
                    return log::warn!("localixd's projects: no localixd here, none known");
                };
                if let Some(desk) = me.upgrade() {
                    desk.carry_recent(client);
                }
                let hearer: ProjectsHearer = Arc::new(move |projects| {
                    if let Some(desk) = me.upgrade() {
                        let roots = projects.iter().map(|project| project.path.clone());
                        desk.kept(roots.map(PathBuf::from).collect());
                    }
                });
                match client.hear_projects(Arc::clone(&hearer)) {
                    Ok(projects) => hearer(&projects),
                    Err(why) => log::warn!("localixd's projects were not read: {why}"),
                }
            });
        if let Err(why) = heard {
            log::warn!("localixd's projects were not read (no thread: {why})");
        }
    }

    /// The app's own recent projects carried to localixd once, the oldest first so the daemon
    /// keeps their order, Home left out: the switcher listed them before localixd kept the list,
    /// and they stay in it. That it was done is a setting localixd keeps ([`CARRIED`]).
    fn carry_recent(&self, client: &Client) {
        match client.prefs() {
            Ok(prefs) if prefs.get(CARRIED) == Some(&serde_json::Value::Bool(true)) => return,
            Ok(_) => {}
            Err(why) => return log::warn!("the recent projects were not carried: {why}"),
        }
        let recent = (self.feed.store()).read(|db| projects::recent(db, PLACES));
        let recent = recent.unwrap_or_else(|why| {
            log::warn!("the recent projects were not read: {why}");
            Vec::new()
        });
        let home = projects::home();
        for project in recent.iter().rev().filter(|project| project.path != home) {
            let folder = project.path.display().to_string();
            if let Err(why) = client.remember_project(&folder).map(drop) {
                log::warn!("{folder} was not carried to localixd's projects: {why}");
            }
        }
        if let Err(why) = client.set_pref(CARRIED, serde_json::Value::Bool(true)) {
            log::warn!("localixd did not keep that the recent projects were carried: {why}");
        }
    }

    /// The roots localixd keeps, in its order: kept, and the switcher drawn again.
    fn kept(&self, roots: Vec<PathBuf>) {
        let mut kept = crate::lock(&self.kept_projects);
        *kept = Some(roots);
        // Under the guard of the change, so the notices are in the order of the changes.
        self.feed.record(&Entity::Projects, Op::Upserted);
    }

    /// The projects the switcher lists: localixd's, each the window's row of its root (made the
    /// first time, nothing read of the folder), then any other this run knows, newest first.
    pub(super) fn places_known(&self) -> Vec<Project> {
        let mut roots = crate::lock(&self.kept_projects).clone().unwrap_or_default();
        roots.truncate(PLACES);
        let now = crate::board::now();
        let made = (self.feed.store()).write(|tx| {
            (roots.iter())
                .map(|root| projects::find_or_make(tx, root, now))
                .collect::<Result<Vec<_>, _>>()
        });
        let mut known = made.unwrap_or_else(|why| {
            log::warn!("localixd's projects were not kept as the window's: {why}");
            Vec::new()
        });
        let mut more: Vec<Project> = (crate::lock(&self.projects).values())
            .filter(|project| !known.iter().any(|kept| kept.id == project.id))
            .cloned()
            .collect();
        more.sort_by_key(|project| std::cmp::Reverse(project.id));
        known.extend(more);
        known
    }
}

/// The folder of the project the window shows, held open in localixd in place of the one
/// before, on a thread of its own. Home is the window's place for what has no project, never
/// one of the person's projects, so it is not held.
pub(super) fn hold_in_daemon(folder: &Path) {
    if folder == projects::home() {
        return;
    }
    let folder = folder.display().to_string();
    let held = std::thread::Builder::new()
        .name("localixd-project".into())
        .spawn(move || {
            if let Some(client) = daemon_here() {
                client.hold_project(&folder);
            }
        });
    if let Err(why) = held {
        log::warn!("localixd was not told the project shown (no thread: {why})");
    }
}

/// The project `folder` is in, as localixd finds it for every client (the nearest repository at
/// or above it, never above the person's home); `folder` itself with no localixd here, or when
/// it refuses. Asks the daemon: called where the person opened a folder, off the main thread.
pub(super) fn root_in_daemon(folder: &Path) -> PathBuf {
    let Some(client) = daemon_here() else {
        return folder.to_path_buf();
    };
    match client.remember_project(&folder.display().to_string()) {
        Ok(root) => PathBuf::from(root),
        Err(why) => {
            log::warn!("localixd did not say {}'s project: {why}", folder.display());
            folder.to_path_buf()
        }
    }
}

/// The app's connection to localixd, when localixd is here: the one the chats use, its `serve`
/// started when it does not answer but never installed for this. None in a test build.
pub(super) fn daemon_here() -> Option<&'static Client> {
    if cfg!(feature = "test-server") {
        return None;
    }
    let path = crate::browser::fresh_commands_path();
    let here = crate::update::localixd().look(path.as_deref()).is_some();
    super::term::daemon_client().filter(|_| here)
}

#[cfg(test)]
#[path = "places_tests.rs"]
mod tests;
