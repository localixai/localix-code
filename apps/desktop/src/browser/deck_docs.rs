//! The documents' row (session.rs): the tabs of the files and pages of the session shown, over
//! the pane that shows one of them. It is the strip's own row of tabs in a view of its own, as
//! wide as that pane; with no document in sight it is out of sight.

use std::collections::HashMap;

use tao::dpi::LogicalSize;

use super::super::file_icons;
use super::super::host::Shared;
use super::super::session;
use super::super::strip::{self, DOCS, Key};
use super::super::{Arranged, platform};
use super::{Deck, Part};
use std::sync::Arc;

impl Deck {
    /// Each tab's documents, and each tab, kept as the layout `arranged` has them now.
    pub(in super::super) fn keep_stacks(&self, arranged: &HashMap<String, Arc<Arranged>>) {
        self.keep_tabs(arranged.values().cloned().collect());
        self.restack();
    }

    /// Each tab's rows read again from the tabs kept: two (its documents, its chats) or, while
    /// they are one pane, one (`merged`).
    pub(super) fn restack(&self) {
        let tabs = crate::lock(&self.tabs).clone();
        let stacks = session::stacks(tabs.iter().map(AsRef::as_ref), self.merged());
        *crate::lock(&self.stacks) = stacks;
    }

    /// The visible pane of each inner row, even when its neighbor has keyboard focus.
    fn row_shown(&self, chats: bool) -> Option<Key> {
        let sight = self.sight();
        let stacks = crate::lock(&self.stacks);
        session::row(&stacks, self.shown_key(), &sight, chats).map(|row| row.0)
    }

    /// How much of the pane is occupied by its tab row.
    pub(super) fn docs_over(&self, key: Option<Key>) -> f64 {
        let Some(key) = key else {
            return 0.0;
        };
        let chats = session::chat(key);
        if self.row_view(chats).is_some() && self.row_shown(chats) == Some(key) {
            DOCS
        } else {
            0.0
        }
    }

    /// The browser keeps its toolbar while a neighboring chat has focus.
    pub(in super::super) fn visible_browser(&self) -> Option<Key> {
        let key = Key::Web(self.web.as_ref()?.active_id());
        let focused = self.shown_key();
        (self.nav.is_some()
            && (focused == Some(key)
                || (focused.is_some_and(session::chat) && self.sight().contains(&key))))
        .then_some(key)
    }

    /// Where toolbar coordinates begin, independent of the focused pane.
    pub(in super::super) fn nav_at(&self) -> (f64, f64) {
        let key = self.visible_browser().or_else(|| self.shown_key());
        let (x, top) = self.pane_origin(key);
        (x, top + self.docs_over(key))
    }

    fn row_view(&self, chats: bool) -> Option<&wry::WebView> {
        if chats {
            self.chats.as_ref()
        } else {
            self.docs.as_ref()
        }
    }

    /// The tab shown once tab `key`, shown now, closes: in a split window (or a tab zoomed), the
    /// pane of the tab used last, else the neighbour that takes its share (`taker`); of
    /// documents alone, the one next to it. None leaves it to the window.
    pub(super) fn after_closed(&self, key: Key) -> Option<Key> {
        if session::chat(key)
            && let Some(next) = session::next(&crate::lock(&self.stacks), key)
        {
            return Some(next);
        }
        let mut sight = self.sight();
        // A tab zoomed is drawn whole again without it: the taker is one of all its panes.
        if self.zoomed() == Some(true) {
            sight = (self
                .tab_tree()
                .map(|tree| tree.visible())
                .into_iter()
                .flatten())
            .filter_map(|key| Key::parse(&key))
            .collect();
        }
        if sight.len() >= 2 {
            return self.taker(key, &sight);
        }
        session::next(&crate::lock(&self.stacks), key)
    }

    /// The row laid over the pane of the document in sight: its place in the tree laid out
    /// (`panes`), else the tabs' whole part (`left`, `width` wide, from `top`); out of sight
    /// with none, or while the pages stand aside (`aside`).
    pub(super) fn place_docs(
        &self,
        panes: Option<&super::panes::Panes>,
        (left, width, top): (f64, f64, f64),
        aside: bool,
    ) {
        for chats in [false, true] {
            let Some(view) = self.row_view(chats) else {
                continue;
            };
            let shown = self.row_shown(chats).filter(|_| !aside);
            let spot = shown.map(|key| {
                panes
                    .and_then(|panes| panes.rect(&key))
                    .map_or((left, width, top), |rect| (rect.x, rect.width, rect.y))
            });
            let (x, wide, y) = spot.unwrap_or((-(left + width + 100.0), width, top));
            platform::bound(view, LogicalSize::new(wide, DOCS), x, y);
        }
    }

    /// Where this row lies in the window, for messages with pane-local coordinates.
    pub(in super::super) fn docs_at(&self, chats: bool) -> (f64, f64) {
        self.pane_origin(self.row_shown(chats))
    }
    /// The documents of the row tab `key` is in, in their order, if it is a document.
    pub(in super::super) fn stack_of(&self, key: Key) -> Option<Vec<Key>> {
        let stacks = crate::lock(&self.stacks);
        stacks.iter().find(|stack| stack.contains(&key)).cloned()
    }

    /// The row told the documents it lists and the one in sight.
    pub(super) fn tell_docs(&self) {
        let sight = self.sight();
        let stacks = crate::lock(&self.stacks);
        for chats in [false, true] {
            let Some(view) = self.row_view(chats) else {
                continue;
            };
            let row = session::row(&stacks, self.shown_key(), &sight, chats);
            let script = strip::docs(row.map(|(on, keys)| (on, keys.as_slice())));
            self.say((Part::Docs(chats), view), "pictures", file_icons::script());
            self.say((Part::Docs(chats), view), "docs", &script);
        }
    }

    /// The documents among `listed` that the lists leave to the row, of the project shown: each
    /// with the tab that stands for its session (session.rs `led`, and `stands_for` for one
    /// the layout has not told of yet).
    pub(in super::super) fn led(
        &self,
        shared: &Shared,
        listed: &[crate::WindowTab],
    ) -> HashMap<String, String> {
        let project = self.shown_project(shared);
        let shown = self.shown_key().map(Key::name);
        let Some(arranged) = shared.arranged_of(&project) else {
            return HashMap::new();
        };
        let mut led = session::led(&arranged, shown.as_deref());
        for tab in Self::project_tabs(listed, &project) {
            if let Some(of) = session::stands_for(Some(&arranged), &tab.id, shown.as_deref()) {
                led.insert(tab.id.clone(), of);
            }
        }
        led
    }
}
