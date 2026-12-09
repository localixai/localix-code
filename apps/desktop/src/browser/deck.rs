//! One window: the terminal sessions' screens, files, boards and chats are tabs of it, each a
//! panel (panel.rs), with a strip along its top (strip.rs) and the tabs listed down its left (the
//! side), which the person slides shut and open. The app has several (windows.rs), each its own
//! deck. A window the person made stays when nothing is left in it (its start of a new tab
//! shows), and goes when they close it, its tabs with it. A terminal the person closes stays live
//! out of sight, and one whose session ended keeps its last screen, both for the history menu
//! (deck_history.rs) to show again. Web pages are not the window's: they open in Chrome.

use std::sync::Arc;
use std::sync::atomic::Ordering;

use tao::event_loop::EventLoopProxy;
use wry::WebView;

use super::frame::{Frame, Look};
use super::host::Cmd;
use super::panel::{self, Held, Open, Opening};
use super::platform;
use super::strip::Key;

#[path = "deck_bars.rs"]
mod bars;
#[path = "deck_build.rs"]
mod construction;
#[path = "deck_docs.rs"]
mod documents;
#[path = "deck_drop.rs"]
mod dropping;
#[path = "deck_find.rs"]
mod finding;
#[path = "deck_preview.rs"]
mod preview;
#[path = "deck_render.rs"]
mod render;
#[path = "deck_said.rs"]
mod said;
#[path = "deck_shown.rs"]
mod showing;

#[path = "deck_acts.rs"]
mod acts;
#[path = "deck_history.rs"]
mod history;
#[path = "deck_keys.rs"]
mod keys;
#[path = "deck_layout.rs"]
mod layout;
#[path = "deck_panes.rs"]
mod panes;
#[path = "deck_side.rs"]
mod side;
#[path = "deck_size.rs"]
mod size;
#[path = "deck_tear.rs"]
mod tear;
#[path = "deck_tree.rs"]
mod tree;
pub(super) use dropping::{Landed, Plan};
pub(super) use history::Revisit;

/// How many ended terminals keep their last screen.
const ENDED_KEPT: usize = 8;

/// What fills the window under the strip.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Shown {
    /// A terminal session's screen: its panel's id.
    Term(u32),
    /// No tab: the project shown has none open, whatever the other projects hold out of sight.
    /// The start of a new tab has the tabs' place.
    Nothing,
}

/// A tab on its way to another window: its panel, with its view as it is.
pub(super) type Carried = Open;

/// What the strip's menu shows while it is open.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Menu {
    /// The tabs the window has held.
    History,
    /// The Event Center.
    Events,
    /// The window's search, under the bar.
    Search,
}

pub(super) struct Deck {
    pub(super) frame: Frame,
    look: Look,
    /// The strip, in a shown window.
    strip: Option<WebView>,
    /// The tabs' column on the window's left: the strip's page in a view of its own. None where
    /// the pages lie in a column (GTK), and the tabs are a row under the strip.
    side: Option<WebView>,
    /// The find row under a terminal (the strip's page again), shown while its find is open.
    nav: Option<WebView>,
    /// The status bar along the window's bottom (the strip's page again), where the side is.
    status: Option<WebView>,
    /// The dividers between a split tab's panes, which the person drags (the strip's page
    /// again, one view each, made as a tree needs them): out of sight while the window is whole.
    lines: Vec<WebView>,
    /// The documents' row over the documents of the session shown (the strip's page again):
    /// out of sight while no document is in sight.
    docs: Option<WebView>,
    chats: Option<WebView>,
    /// Each tab's documents, as the layout was last drawn (session.rs): what the row lists and
    /// lies over.
    stacks: std::sync::Mutex<Vec<Vec<Key>>>,
    /// Each tab of the window's projects, as the layout was last drawn: the shown pane's tab is
    /// drawn from it (deck_panes.rs).
    tabs: std::sync::Mutex<Vec<Arc<super::Arranged>>>,
    /// What of the shown tab's tree waits for the layout (split.rs).
    pub(super) split: super::split::Split,
    /// The panes the person used, the latest first: a way to a pane ties to the one used last,
    /// and a pane closed leaves the keys to it (deck_keys.rs). Never kept.
    recent: std::sync::Mutex<Vec<Key>>,
    /// The carried tab standing where it would land, while one does (deck_preview.rs): the
    /// window is laid out as that landing would lay it, and nothing is told until it is let go.
    preview: Option<preview::Preview>,
    /// What carrying a tab over the panes cost, for checks.
    cost: std::sync::Mutex<preview::Cost>,
    /// The side is open, or slid shut.
    side_open: bool,
    /// The side's width while open, in points: `strip::SIDE` until the person drags its edge.
    side_width: f64,
    /// How wide the side is now, in points: `side_width` open, its rail shut.
    side_now: f64,
    /// Last minimum sent to the native window.
    minimum: std::sync::Mutex<tao::dpi::LogicalSize<f64>>,
    /// Whether the shown session's documents and chat are one pane with one row of tabs, the
    /// window too narrow for them side by side (split.rs `merged`, `Deck::fit`).
    merged: std::sync::atomic::AtomicBool,
    /// The glass under the strip's open list.
    pane: Option<platform::Pane>,
    /// What each part of the strip (and the page shown, none) was last told, by kind: the same
    /// again is not sent (`Deck::say`).
    said: std::sync::Mutex<said::Said<(Option<Part>, &'static str)>>,
    /// Refreshes held while a command is carried out, drawn once at its end (`Deck::hold`).
    held: said::Held,
    terms: Vec<Open>,
    pub(super) shown: Shown,
    /// The menu open, if one is: it takes the window, the tabs stand aside.
    menu: Option<Menu>,
    /// The app's welcome, while it is up: laid over all the window holds (welcome.rs).
    welcome: Option<WebView>,
    /// What the offer bar under the strip shows now (offer.rs), if anything.
    offer: std::sync::Mutex<Option<super::offer::Bar>>,
    /// Each terminal's find while its row is open (deck_find.rs).
    finds: finding::Finds,
    /// The loop's own handle: a tab's picture, drawn later, comes back through it.
    proxy: EventLoopProxy<Cmd>,
}

impl Deck {
    /// Whether the window is on the person's screen (it has its strip), not headless.
    pub(super) fn is_shown(&self) -> bool {
        self.strip.is_some()
    }

    /// A terminal's (or a board's) tab added, and shown when it is of the project shown.
    pub(super) fn add_term(
        &mut self,
        opening: Opening,
        shown: bool,
        proxy: &EventLoopProxy<Cmd>,
    ) -> Result<(), String> {
        let open = panel::open(opening, &self.frame.native, self.look, proxy.clone())?;
        // A session's id used again: the screen kept of the one before is not this one's.
        self.terms.retain(|kept| kept.id != open.id);
        if shown {
            // A tab that opens is a tab of its own: the window shows it whole, and a split
            // stays its tab's, back with any of its panes.
            self.shown = Shown::Term(open.id);
        }
        self.terms.push(open);
        Ok(())
    }

    pub(super) fn term(&self, id: u32) -> Option<&Open> {
        self.terms.iter().find(|open| open.id == id)
    }

    /// Terminal `id`'s caller let it go: its last screen is kept, out of the tabs, the oldest
    /// such one let go past a few (its id, then: the tab is gone).
    pub(super) fn end_term(&mut self, id: u32) -> Option<u32> {
        if let Some(open) = self.terms.iter_mut().find(|open| open.id == id) {
            open.held = Held::Ended;
            open.slot.alive.store(false, Ordering::SeqCst);
        }
        let ended = |open: &&Open| open.held == Held::Ended;
        let mut gone = None;
        if self.terms.iter().filter(ended).count() > ENDED_KEPT
            && let Some(at) = self.terms.iter().position(|open| open.held == Held::Ended)
        {
            gone = Some(self.terms.remove(at).id);
        }
        self.settle();
        gone
    }

    /// The person closed terminal `id`'s tab: its program runs on, and its screen is painted
    /// out of sight until it is shown again.
    pub(super) fn hide_term(&mut self, id: u32) {
        self.held(id, Held::Live, Held::Hidden);
        self.settle();
    }

    /// Terminal `id` a tab again, if the person had closed it.
    pub(in super::super) fn unhide_term(&mut self, id: u32) {
        self.held(id, Held::Hidden, Held::Live);
    }

    fn held(&mut self, id: u32, from: Held, to: Held) {
        let found = self.terms.iter_mut().find(|open| open.id == id);
        if let Some(open) = found.filter(|open| open.held == from) {
            open.held = to;
        }
    }

    /// Every terminal's caller is told the window is gone.
    fn let_go(&self) {
        for open in &self.terms {
            open.slot.alive.store(false, Ordering::SeqCst);
        }
    }

    pub(super) fn titled(&mut self, id: u32, title: String) {
        if let Some(open) = self.terms.iter_mut().find(|open| open.id == id) {
            open.title = title;
        }
    }

    /// Every pane in this window: its terminals, files, boards and chats.
    pub(super) fn keys(&self) -> Vec<Key> {
        self.terms.iter().map(|open| Key(open.id)).collect()
    }

    /// Whether pane `key` (`w1`, `t2`, `b1`) is in this window, open or kept.
    pub(super) fn has(&self, key: &str) -> bool {
        match Key::parse(key) {
            Some(Key(id)) => self.term(id).is_some(),
            None => false,
        }
    }

    /// Tab `key` leaves for another window, its view as it is (docs/windows.md): another tab
    /// is shown in its place when it was the one shown.
    pub(super) fn take(&mut self, key: Key) -> Option<Carried> {
        let shown = self.shown_key() == Some(key);
        let Key(id) = key;
        let at = (self.terms.iter()).position(|open| open.id == id && open.held == Held::Live)?;
        let carried = self.terms.remove(at);
        if shown && let Some(Key(next)) = self.keys().into_iter().find(|other| *other != key) {
            self.shown = Shown::Term(next);
        }
        Some(carried)
    }

    /// A tab come from another window: its view is put in this one as it was, and shown.
    pub(super) fn take_in(&mut self, open: Carried) {
        open.face.reparent(&self.frame.native);
        self.shown = Shown::Term(open.id);
        self.terms.retain(|kept| kept.id != open.id);
        self.terms.push(open);
    }

    /// Whether `window` (an NSWindow's address) is this window.
    #[cfg(target_os = "macos")]
    pub(super) fn is_window(&self, window: usize) -> bool {
        use tao::platform::macos::WindowExtMacOS;
        self.frame.native.ns_window().addr() == window
    }

    /// Elsewhere no press is told of.
    #[cfg(not(target_os = "macos"))]
    #[expect(
        clippy::unused_self,
        reason = "the deck's question on macOS, where it reads the window"
    )]
    pub(super) fn is_window(&self, _window: usize) -> bool {
        false
    }
}

impl Drop for Deck {
    /// Every terminal's caller is told the window is gone, a hidden one's too.
    fn drop(&mut self) {
        self.let_go();
    }
}

/// Which part of the window the strip's page draws.
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
enum Part {
    Strip,
    Side,
    Nav,
    /// A divider between a split tab's panes: its place among the tree's dividers.
    Line(usize),
    /// The row of a session's documents, over their pane.
    Docs(bool),
    /// The status bar along the window's bottom.
    Status,
}

/// How many times a part of the strip loaded its page: one that loads again has lost what it was
/// told, so the next refresh tells it all again (`Deck::say`).
pub(super) static LOADS: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
