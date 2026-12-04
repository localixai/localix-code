//! A tab of a kind that draws itself (`crate::kind`): one tab of each kind in a project, opened
//! the first time it is asked for and shown after; or, for a kind whose tabs are documents
//! (`About::document`), a new one each time, in the session it was opened from. The desk gives it a key, a
//! pane of the ledger and a panel of the window, and hands the kind what an agent calls and
//! what the person does in its page; what the tab holds and does is the kind's alone.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex, Weak};

use serde_json::Value;

use crate::browser::Panel;
use crate::kind::{About, Kind, Told};
use crate::projects::ProjectId;

use super::actions::Tab;
use super::{Call, Desk, Failure, Output};

#[path = "made_tab.rs"]
mod tab;
use tab::Held;

/// What the person did in a page that waits to be worked; more than a person does at once.
const WAITING: usize = 64;

/// What a tab's worker thread is handed, in the order it came.
enum Work {
    /// The person did this in the page.
    Posted(String),
    /// The page loaded, at first or again.
    Loaded,
    /// The person let files go over the page: their paths.
    Dropped(Vec<std::path::PathBuf>),
}

/// A project's tab of a kind, as the desk holds it.
pub(super) struct Kept {
    held: Arc<Held>,
}

/// The kinds of tab that draw themselves, as they were listed when the desk was made, and the
/// tabs of them open: a project's one of a kind by the kind's name, a document by its own key.
pub(super) struct Tabs {
    pub(super) kinds: Vec<Arc<dyn Kind>>,
    held: Mutex<HashMap<(ProjectId, String), Kept>>,
    next: AtomicU32,
}

impl Tabs {
    pub(super) fn new() -> Self {
        let kinds = crate::kind::all();
        Self {
            kinds,
            held: Mutex::default(),
            next: AtomicU32::new(1),
        }
    }
}

impl Desk {
    /// What the kind named `id` says of itself, when the desk has it.
    pub(super) fn kind_named(&self, id: &str) -> Option<&'static About> {
        (self.made.kinds.iter().map(|kind| kind.about())).find(|about| about.id == id)
    }

    /// What the kind whose tabs compare a file with Git says of itself (`Kind::compares`).
    pub(super) fn comparison(&self) -> Option<&'static About> {
        (self.made.kinds.iter().find(|kind| kind.compares())).map(|kind| kind.about())
    }

    /// What the kind whose tabs show a turn's changes says of itself (`Kind::shows_changes`).
    pub(super) fn changes_kind(&self) -> Option<&'static About> {
        (self.made.kinds.iter().find(|kind| kind.shows_changes())).map(|kind| kind.about())
    }

    /// Whether a pane of `kind` is a document, as the desk's kinds say (`beside::document`).
    pub(super) fn document(&self, kind: crate::ledger::Kind) -> bool {
        super::beside::document(&self.made.kinds, kind)
    }

    /// The kind `about` is of, and its place among the kinds.
    fn kind_of(&self, about: &About) -> Result<(usize, Arc<dyn Kind>), String> {
        (self.made.kinds.iter().enumerate())
            .find(|(_, kind)| kind.about().id == about.id)
            .map(|(at, kind)| (at, Arc::clone(kind)))
            .ok_or_else(|| format!("there is no kind of tab `{}`", about.id))
    }

    /// A call on the project's tab of kind `about`: opened when there is none (of a document
    /// kind, a new one, unless one open shows what this would: `Kind::shows`). With a field of the kind's own, the kind answers it; with none,
    /// the tab is shown and read.
    pub(super) fn made(
        &self,
        call: &Call,
        about: &'static About,
        args: &Value,
    ) -> Result<Output, Failure> {
        self.made_with(call, about, args, false)
    }

    /// As `made`; `session`, a new tab starts a work session of its own rather than joining the
    /// one in sight (a new work session is its chat alone).
    pub(super) fn made_with(
        &self,
        call: &Call,
        about: &'static About,
        args: &Value,
        session: bool,
    ) -> Result<Output, Failure> {
        let (at, kind) = self.kind_of(about)?;
        if !kind.tooled() && !call.person {
            return Err(format!(
                "the {} is the person's alone: no tool acts in it",
                about.title
            )
            .into());
        }
        let held = {
            let mut made = crate::lock(&self.made.held);
            let one = (call.project.id, about.id.to_string());
            let shows = kind.shows(args).filter(|_| about.document);
            let existing = match &shows {
                Some(shows) => (made.iter()).find_map(|((project, _), kept)| {
                    let same = *project == call.project.id
                        && kept.held.key.starts_with(about.letter)
                        && kept.held.shows.as_ref() == Some(shows);
                    same.then_some(kept)
                }),
                None => made.get(&one).filter(|_| !about.document),
            };
            match existing {
                Some(kept) => Arc::clone(&kept.held),
                None => {
                    let held = self.new_made(call, at, &kind, args, session)?;
                    let kept = Kept {
                        held: Arc::clone(&held),
                    };
                    let by = if about.document {
                        (call.project.id, held.key.clone())
                    } else {
                        one
                    };
                    made.insert(by, kept);
                    held
                }
            }
        };
        let tab: Arc<dyn crate::kind::Tab> = Arc::clone(&held) as _;
        let own = args.as_object().is_some_and(|given| {
            (about.fields.iter()).any(|(name, _)| given.get(*name).is_some_and(|v| !v.is_null()))
        });
        if own {
            let said = kind.call(args, &tab)?;
            return Ok(Output {
                report: format!("{}: {}", held.key, said.report),
                state: said.state,
                shot: None,
                missed: false,
            });
        }
        if self.browser.is_some() && self.reveal(call, &held.key).is_err() {
            // The window went with the tab (the person closed its last one): it has a tab again.
            self.own_made(&held.key, call, &kind, args, session);
            // The old panel let go first: it shares the new one's id.
            drop(crate::lock(&held.panel).take());
            let panel = self.made_panel(at, &kind, &held, self.quiet(call), call, args);
            *crate::lock(&held.panel) = panel;
            self.reveal(call, &held.key)?;
        }
        Ok(Output {
            report: format!("{} ({}): {}", held.key, about.id, kind.summary()),
            state: Some(kind.text()),
            shot: None,
            missed: false,
        })
    }

    /// Tab `key` is a pane of the call's project, of kind `kind` opened with `args`: its title, and
    /// the file it shows (`Kind::shows`) kept as the pane's `cwd`, so it opens again with it.
    fn own_made(&self, key: &str, call: &Call, kind: &Arc<dyn Kind>, args: &Value, session: bool) {
        let (about, title, shows) = (kind.about(), kind.title_for(args), kind.shows(args));
        let facts = super::ledger::Facts {
            title: &title,
            cwd: shows.as_deref().map(std::path::Path::new),
            work: session,
            ..super::ledger::Facts::default()
        };
        self.own(key, call, crate::ledger::Kind::Made(about.id), facts);
    }

    /// The call's project's tab of `kind`, new: its key, its pane, its panel where a window shows.
    fn new_made(
        &self,
        call: &Call,
        at: usize,
        kind: &Arc<dyn Kind>,
        args: &Value,
        session: bool,
    ) -> Result<Arc<Held>, String> {
        let about = kind.about();
        let n = self.made.next.fetch_add(1, Ordering::SeqCst);
        if crate::browser::made(at, n).is_none() {
            return Err(format!("no more tabs of kind `{}` in this run", about.id));
        }
        let key = format!("{}{n}", about.letter);
        self.own_made(&key, call, kind, args, session);
        let held = Arc::new(Held {
            key,
            group: crate::projects::key(call.project.id),
            folder: call.project.path.clone(),
            shows: kind.shows(args),
            kept: Mutex::new(args["kept"].as_str().map(String::from)),
            panel: Mutex::default(),
            desk: Weak::clone(&self.me),
        });
        let panel = self.made_panel(at, kind, &held, self.quiet(call), call, args);
        *crate::lock(&held.panel) = panel;
        Ok(held)
    }

    /// The panel of tab `held`: what the person does in its page and each load of the page go to
    /// its kind on a thread of their own, in the order they came; the thread ends with the panel.
    ///
    /// `aside`, its tab opens beside the tab in sight and does not take the window.
    fn made_panel(
        &self,
        at: usize,
        kind: &Arc<dyn Kind>,
        held: &Arc<Held>,
        aside: bool,
        call: &Call,
        args: &Value,
    ) -> Option<Arc<Panel>> {
        let browser = self.browser.as_ref()?;
        let n = held.key.get(1..)?.parse().ok()?;
        let id = crate::browser::made(at, n)?;
        let title = format!("desk · {} · {}", kind.title_for(args), call.project.name);
        browser.group(&held.key, &held.group);
        if aside {
            browser.aside(&held.key);
        }
        let panel = Arc::new(browser.panel(id, &title, kind.page_for(&title, args)));
        let (to_worker, works) = std::sync::mpsc::sync_channel::<Work>(WAITING);
        let (kind, tab) = (Arc::clone(kind), Arc::downgrade(held));
        let worker = std::thread::Builder::new()
            .name("desk-person-kind".into())
            .spawn(move || {
                for work in works {
                    let Some(held) = tab.upgrade() else { return };
                    let tab: Arc<dyn crate::kind::Tab> = held;
                    match work {
                        Work::Posted(posted) => kind.posted(&posted, &tab),
                        Work::Loaded => kind.loaded(&tab),
                        Work::Dropped(paths) => kind.told(&tab, &Told::Dropped(&paths)),
                    }
                }
            });
        if let Err(why) = worker {
            log::warn!("{} takes no action from the person: {why}", held.key);
        }
        let (loaded, dropped) = (to_worker.clone(), to_worker.clone());
        panel.on_drop(Arc::new(move |paths| {
            if dropped.try_send(Work::Dropped(paths)).is_err() {
                log::warn!("files let go over a tab were dropped: too much waits");
            }
        }));
        panel.keyboard(Arc::new(move |posted: &str| {
            if to_worker
                .try_send(Work::Posted(posted.to_string()))
                .is_err()
            {
                log::warn!("what the person did in a tab was dropped: too much waits");
            }
        }));
        panel.on_load(Arc::new(move || {
            if loaded.try_send(Work::Loaded).is_err() {
                log::warn!("a tab was not painted as its page loaded: too much waits");
            }
        }));
        Some(panel)
    }

    /// Whether a board, a terminal or a tab of a kind is in the window: it shows the window as
    /// much as a page does.
    pub(super) fn panels_open(&self) -> bool {
        !crate::lock(&self.sessions).is_empty()
            || (crate::lock(&self.boards).values()).any(|kept| kept.panel.is_some())
            || (crate::lock(&self.made.held).values())
                .any(|kept| crate::lock(&kept.held.panel).is_some())
    }

    /// Whether `tab` is project `project`'s tab of a kind that draws itself.
    pub(super) fn made_of(&self, project: ProjectId, tab: &Tab) -> bool {
        let super::actions::Kind::Made(about) = tab.kind else {
            return false;
        };
        let by = if about.document {
            tab.key.clone()
        } else {
            about.id.to_string()
        };
        (crate::lock(&self.made.held).get(&(project, by)))
            .is_some_and(|kept| kept.held.key == tab.key)
    }

    /// A tab of kind `about` as an agent reads it.
    pub(super) fn made_text(&self, about: &About) -> String {
        (self.kind_of(about)).map_or_else(|why| why, |(_, kind)| kind.text())
    }

    /// A tab of kind `about` in a few words, for `list`.
    pub(super) fn made_summary(&self, about: &About) -> String {
        (self.kind_of(about)).map_or_else(|_| String::new(), |(_, kind)| kind.summary())
    }

    /// Tab `key` closed: its panel goes with it. What its kind keeps is kept.
    pub(super) fn close_made(&self, key: &str) -> Result<String, String> {
        match self.forget_made(key) {
            true => Ok(format!("Closed {key}.")),
            false => Err(format!("there is no tab {key}")),
        }
    }

    /// Tab `key` is no tab of a kind that draws itself any more; whether it was one. Its kind
    /// hears it closed, once the tabs' lock is let go, and ends what it kept for it.
    pub(super) fn forget_made(&self, key: &str) -> bool {
        let gone: Vec<Kept> = {
            let mut made = crate::lock(&self.made.held);
            let keys: Vec<_> = (made.iter())
                .filter(|(_, kept)| kept.held.key == key)
                .map(|(by, _)| by.clone())
                .collect();
            keys.iter().filter_map(|by| made.remove(by)).collect()
        };
        let Some(letter) = key.chars().next().filter(|_| !gone.is_empty()) else {
            return false;
        };
        drop(gone);
        self.forget_chat(key);
        let kind = (self.made.kinds.iter()).find(|kind| kind.about().letter == letter);
        if let Some(kind) = kind {
            kind.closed(key);
        }
        true
    }
}

#[cfg(test)]
#[path = "made_tests.rs"]
mod tests;
