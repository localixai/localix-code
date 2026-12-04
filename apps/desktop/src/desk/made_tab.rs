//! A tab of a kind that draws itself as its kind sees it (`crate::kind::Tab`): its key, its
//! project's folder, the panel it paints, and what it asks of the desk (a page or a file opened
//! for the person, a question in the window's dialog, an entry moved to the Trash, what a
//! session's companion is told, what a source it attaches holds and what its chip leads to). The desk finds one by its key here, with its kind.

use std::path::{Path, PathBuf};

use serde_json::Value;
use std::sync::{Arc, Mutex, Weak};

use crate::browser::{Asked, Panel};
use crate::kind::{Gathered, Kind, Shown, Source, Told};
use crate::projects::ProjectId;

use super::super::Desk;

/// A tab as its kind holds it: the panel it paints, and the desk for what it asks.
pub(in crate::desk) struct Held {
    pub(super) key: String,
    /// The key of its project, as the window groups tabs.
    pub(super) group: String,
    /// Its project's folder.
    pub(super) folder: PathBuf,
    /// What it shows, as its kind said when it opened (`Kind::shows`).
    pub(super) shows: Option<String>,
    /// What it shows of its own now (`Tab::keep`), from its pane when it opened again.
    pub(super) kept: Mutex<Option<String>>,
    pub(super) panel: Mutex<Option<Arc<Panel>>>,
    pub(super) desk: Weak<Desk>,
}

impl crate::kind::Tab for Held {
    fn key(&self) -> &str {
        &self.key
    }

    fn folder(&self) -> &Path {
        &self.folder
    }

    fn paint(&self, frame: &str) {
        let panel = crate::lock(&self.panel).clone();
        if let Some(panel) = panel {
            panel.paint(frame);
        }
    }

    fn browse(&self, url: &str) {
        if let Some(desk) = self.desk.upgrade() {
            desk.person_asked(&self.group, Asked::Page(Some(url.to_string())));
        }
    }

    fn follow(&self, url: &str) {
        let desk = self.desk.upgrade();
        match desk.as_ref().and_then(|desk| desk.browser.as_ref()) {
            Some(browser) => browser.link(&self.group, url),
            None => self.browse(url),
        }
    }

    fn ask(&self, question: &crate::kind::Question) -> Option<crate::kind::Given> {
        let desk = self.desk.upgrade()?;
        desk.browser.as_ref()?.ask(question)
    }

    fn shows(&self) -> Option<&str> {
        self.shows.as_deref()
    }

    fn keep(&self, shown: Option<&str>) {
        *crate::lock(&self.kept) = shown.map(String::from);
        if let Some(desk) = self.desk.upgrade() {
            desk.keep_shown(&self.key, shown);
        }
    }

    fn kept(&self) -> Option<String> {
        crate::lock(&self.kept).clone()
    }

    fn trash(&self, path: &Path) -> Result<(), String> {
        super::super::files_ops::trash(path).map_err(|why| why.said())
    }

    fn open_file(&self, path: &Path) {
        if let Some(desk) = self.desk.upgrade() {
            desk.person_asked(&self.group, Asked::File(path.to_path_buf()));
        }
    }

    fn open_at(&self, path: &Path, line: Option<u32>, col: Option<u32>) {
        if let Some(desk) = self.desk.upgrade() {
            desk.person_followed(&self.group, path, line, col);
        }
    }

    fn ready(&self) {
        if let Some(desk) = self.desk.upgrade() {
            desk.chat_ready(&self.key);
        }
    }

    fn agent_access(&self) -> Option<crate::kind::Access> {
        (self.desk.upgrade())?.agent_access(&self.key, &self.folder)
    }

    fn gather(&self, source: &Source) -> Result<Gathered, String> {
        let desk = (self.desk.upgrade()).ok_or_else(|| "The window is closing.".to_string())?;
        desk.chat_gather(&self.key, &self.folder, source)
    }

    fn show(&self, what: Shown) {
        if let Some(desk) = self.desk.upgrade() {
            desk.chat_show(&self.key, &self.group, what);
        }
    }

    fn git(&self, words: &str) {
        if let Some(desk) = self.desk.upgrade() {
            desk.chat_git(&self.key, &self.group, words);
        }
    }

    fn copy(&self, text: &str) {
        if let Some(desk) = self.desk.upgrade() {
            desk.chat_copy(text);
        }
    }

    fn compare(&self, changes: &Value) {
        if let Some(desk) = self.desk.upgrade() {
            desk.person_asked(&self.group, Asked::Changes(changes.clone()));
        }
    }
}

/// A tab of a kind that draws itself, found by its key: the tab as its kind sees it, its kind,
/// and its project.
pub(in crate::desk) type Found = (Arc<dyn crate::kind::Tab>, Arc<dyn Kind>, ProjectId);

impl Desk {
    /// Tab `key` of a kind that draws itself, when it is open.
    pub(in crate::desk) fn made_tab(&self, key: &str) -> Option<Found> {
        let (held, project) = {
            let made = crate::lock(&self.made.held);
            (made.iter()).find_map(|((project, _), kept)| {
                (kept.held.key == key).then(|| (Arc::clone(&kept.held), *project))
            })?
        };
        let letter = key.chars().next()?;
        let kind = (self.made.kinds.iter()).find(|kind| kind.about().letter == letter)?;
        Some((held as _, Arc::clone(kind), project))
    }

    /// `paths` let go over tab `key` of a kind that draws itself, told to its kind; whether
    /// `key` is such a tab.
    pub(in crate::desk) fn made_dropped(&self, key: &str, paths: &[PathBuf]) -> bool {
        let Some((tab, kind, _)) = self.made_tab(key) else {
            return false;
        };
        kind.told(&tab, &Told::Dropped(paths));
        true
    }
}
