//! The native window: a `tao` event loop on the main thread that opens one window when asked (it
//! exists only once it is needed): the terminal sessions' screens, files, the board and the chats
//! are its tabs (deck.rs), each a view of its own. The caller's work runs on a worker thread and
//! reaches the window through [`Cmd`]s on the event loop's proxy. Here, what they share; the loop
//! is host_events.rs, the work thread's handle host_handle.rs.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use tao::event_loop::EventLoopProxy;

use super::capture::Shot;
use super::panel;
use super::strip::Key;
pub use super::told::{
    Answers, Arranged, Arranging, Asked, CenterDid, Confirm, Drawn, Heard, Ledger, Past, Place,
    Side, TabKind,
};

#[path = "host_commands.rs"]
mod commands;
pub(super) use commands::{Cmd, GitFor};

#[path = "host_events.rs"]
mod events;
#[path = "host_handle.rs"]
mod handle;
#[path = "host_presence.rs"]
mod presence;
#[path = "host_term.rs"]
mod term;
#[path = "host_window.rs"]
mod window;
pub use events::host;

/// How a window is dressed, for checks: see [`Browser::dressed`].
pub type Dressing = (usize, isize, bool, f64, bool);

/// State the event loop and the worker share.
pub(super) struct Shared {
    /// Who hears what the person does in the window.
    listener: Mutex<Option<Listener>>,
    /// The group (a project) of each tab, by key, as its opener named it.
    pub(super) groups: Mutex<HashMap<String, String>>,
    /// The projects the window knows, as the app tells them (`Browser::places`).
    pub(super) places: Mutex<Vec<Place>>,
    /// Which project the window shows, and what it knows of the others (host_project.rs).
    pub(super) scope: Mutex<super::scope::Scope>,
    /// The window's own Settings tab, once opened.
    pub(super) settings: Mutex<Option<panel::Panel>>,
    /// What a terminal's program says it is doing (the title it set), by key.
    pub(super) details: Mutex<HashMap<String, String>>,
    /// The Event Center's events, as the desk last sent them (a JSON list, newest first).
    pub(super) center: Mutex<String>,
    /// Each project's past (its tabs), as the app tells it (`Browser::ledger`), by the project's
    /// key: for the history menu.
    pub(super) ledgers: Mutex<HashMap<String, Ledger>>,
    /// Each window's projects' tabs as the layout keeps them (`Cmd::Arranged`), by the window and
    /// the project's key: their order and their splits. Written only as the app tells it: the
    /// window keeps none of its own. Shared, so what reads it takes no copy.
    pub(super) arranged: Mutex<HashMap<(i64, String), Arc<Arranged>>>,
    /// The window in use, by its row in the layout (0: not known yet): the one the person works
    /// in, where what opens with no window named goes.
    pub(super) in_use: std::sync::atomic::AtomicI64,
    /// Where the person put the window, for the process.
    pub(super) kept: Mutex<super::placement::Kept>,
    /// What the offer bar knows, and the agents in the terminals.
    pub(super) offers: super::offer::Offers,
    /// Where each terminal is now (its program's folder), by tab key: its menu works there.
    pub(super) folders: Mutex<HashMap<String, std::path::PathBuf>>,
    /// The terminals whose program says it is at work, by tab key: their tabs are marked so.
    pub(super) working: Mutex<HashMap<String, super::Working>>,
    /// The trees of files the windows show (tree.rs).
    pub(super) trees: Mutex<super::tree::Trees>,
}

/// Told what the person did to a tab (its key; `window` for the whole window), in words.
type Listener = Arc<dyn Fn(&str, Heard<'_>) + Send + Sync>;

impl Shared {
    /// Tabs `keys` are gone: what was kept of each by its key goes, so a later tab of the same
    /// key starts with none of it (its project, what it said it was doing).
    pub(super) fn forget(&self, keys: &[Key]) {
        let (mut groups, mut details) = (crate::lock(&self.groups), crate::lock(&self.details));
        for key in keys {
            groups.remove(&key.name());
            details.remove(&key.name());
        }
    }

    /// Tell the listener what the person did to `key`.
    pub(super) fn heard(&self, key: &str, what: Heard<'_>) {
        // Cloned out: the app's listener runs with no guard held.
        let listen = crate::lock(&self.listener).clone();
        if let Some(listen) = listen {
            listen(key, what);
        }
    }

    /// Project `group`'s tabs in the window in use, as the layout keeps them.
    pub(super) fn arranged_of(&self, group: &str) -> Option<Arc<Arranged>> {
        let window = self.in_use.load(std::sync::atomic::Ordering::SeqCst);
        (crate::lock(&self.arranged).get(&(window, group.to_string()))).cloned()
    }

    /// Every project's tabs in the window in use, by the project's key.
    pub(super) fn arranged_here(&self) -> HashMap<String, Arc<Arranged>> {
        let window = self.in_use.load(std::sync::atomic::Ordering::SeqCst);
        (crate::lock(&self.arranged).iter())
            .filter(|((of, _), _)| *of == window)
            .map(|((_, group), arranged)| (group.clone(), Arc::clone(arranged)))
            .collect()
    }
}

/// The browser host as the work thread holds it: it opens the one window on demand.
#[derive(Clone)]
pub struct Browser {
    proxy: EventLoopProxy<Cmd>,
    shared: Arc<Shared>,
}

/// The panel id that names the strip's own page, for checks.
pub(super) const STRIP: u32 = u32::MAX;

/// The panel id that names the page the tabs are listed in, for checks: the side, or the strip
/// where there is none.
pub(super) const TABS: u32 = u32::MAX - 2;
/// The view under the strip (a terminal's find row, a new tab's start), for checks.
pub(super) const NAV_PAGE: u32 = u32::MAX - 3;

#[cfg(test)]
#[path = "host_tests.rs"]
mod tests;
