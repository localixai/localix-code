//! The window's layout: the strip along the top, the tabs' column (the side) down the left under
//! it, what is shown beside that, the rest out of sight, and the strip and the side told what the
//! window holds. While the history menu is open the strip takes the whole window.

use tao::dpi::LogicalSize;

use super::super::tabs::Tabs;

use super::super::strip::{BAR, HEIGHT, Key, STATUS};
use super::super::tabs::pin;
use super::{Deck, Shown};
use crate::layout::geometry::Rect;

impl Deck {
    /// The keys go to the tab shown, after the person switched to it themselves (with no tab
    /// shown, to the start of a new one): never while the window is not the key window (an
    /// agent's switch, or another app in front), while the person types in the strip, or while
    /// a menu is open.
    pub(in super::super) fn focus_shown(&self) {
        if self.typing || self.covered() || !self.frame.is_key() {
            return;
        }
        let view = match self.shown {
            Shown::Web => self.web.as_ref().map(Tabs::active),
            Shown::Term(id) => match self.term(id) {
                Some(open) => return open.face.focus(),
                None => None,
            },
            Shown::Nothing => None,
        };
        // No tab shown: the start of a new one takes them, never a tab out of sight.
        let view = view.or_else(|| self.nav.as_ref().filter(|_| self.blank()));
        if let Some(view) = view {
            let _ = view.focus();
        }
    }

    /// Whether the window can show a dialog (dialog.rs): it has a strip to draw it, and is on
    /// screen. Away, a question is asked as the system asks.
    pub(in super::super) fn dialogs(&self) -> bool {
        let native = &self.frame.native;
        self.strip.is_some() && native.is_visible() && !native.is_minimized()
    }

    /// The views under a dialog kept still while it is up (hush.rs), and let go after.
    fn hush(&self) {
        let on = self.strip.is_some() && super::super::dialog::up();
        let pages = self.web.as_ref().map(Tabs::active);
        for open in &self.terms {
            open.face.hush(on);
        }
        for view in pages
            .into_iter()
            .chain(&self.side)
            .chain(&self.nav)
            .chain(&self.docs)
            .chain(&self.chats)
            .chain(&self.status)
        {
            super::super::hush::set(view, on);
        }
    }

    /// Whether the strip has the whole window: a menu is open, or a dialog is up.
    pub(super) fn covered(&self) -> bool {
        self.menu.is_some() || (self.strip.is_some() && super::super::dialog::up())
    }

    /// How tall the strip is: its bar, the tabs' row where there is no side, and an offer.
    pub(in super::super) fn top(&self) -> f64 {
        if self.strip.is_none() {
            return 0.0;
        }
        let own = if self.side.is_some() { BAR } else { HEIGHT };
        let offering = crate::lock(&self.offer).is_some();
        let offer = if offering {
            super::super::offer::ROW
        } else {
            0.0
        };
        own + offer
    }

    /// Where the pane of tab `key` begins in the window: the top left of its place in a split
    /// tab, else of the tabs' whole part.
    pub(super) fn pane_origin(&self, key: Option<Key>) -> (f64, f64) {
        let (_, left, top) = self.area(false);
        let rect = key.and_then(|key| self.panes()?.rect(&key));
        rect.map_or((left, top), |rect| (rect.x, rect.y))
    }

    /// What the offer bar shows now.
    pub(in super::super) fn offered(&self) -> Option<super::super::offer::Bar> {
        crate::lock(&self.offer).clone()
    }

    /// Whether a page is what the window shows (not a terminal, a board or Settings): what the
    /// app menu's page-only items are valid for.
    pub(in super::super) fn page_shown(&self) -> bool {
        self.shown == Shown::Web && self.web.is_some()
    }

    /// How tall the status bar along the window's bottom is: none where there is no side.
    fn foot(&self) -> f64 {
        self.status.as_ref().map_or(0.0, |_| STATUS)
    }

    /// How far from the window's top the status bar starts, for the points its page says.
    pub(in super::super) fn status_top(&self) -> f64 {
        let native = &self.frame.native;
        let size = native.inner_size().to_logical::<f64>(native.scale_factor());
        (size.height - self.foot()).max(0.0)
    }

    /// The status bar along the window's bottom, as wide as the window.
    fn place_status(&self) {
        let Some(status) = &self.status else {
            return;
        };
        let native = &self.frame.native;
        let size = native.inner_size().to_logical::<f64>(native.scale_factor());
        let bar = LogicalSize::new(size.width, STATUS);
        super::super::platform::bound(status, bar, 0.0, self.status_top());
        super::super::platform::follow(status, super::super::platform::Follow::Bottom);
    }

    /// The side at its width, its rail when shut, `tall` points high from `top`.
    fn place_side(&self, tall: f64, top: f64) {
        let Some(side) = &self.side else {
            return;
        };
        let column = LogicalSize::new(self.side_wide(), tall);
        super::super::platform::bound(side, column, 0.0, top);
        super::super::platform::follow(side, super::super::platform::Follow::Side);
    }

    /// How much of the window's left the side keeps now: the tabs lie beside it.
    fn left(&self) -> f64 {
        self.side.as_ref().map_or(0.0, |_| self.side_wide())
    }

    /// The shown tab's part of the window, under the strip (and a page's toolbar) and beside the
    /// side, its place in a split one: its size, and how far from the window's left and top it
    /// starts.
    pub(super) fn content(&self) -> (LogicalSize<f64>, f64, f64) {
        let browser = self.visible_browser();
        let browsing = browser.is_some();
        let (size, left, top) = self.area(browsing);
        let now = browser.or_else(|| self.shown_key());
        // A document's pane starts under the row of its session's documents.
        let docs = self.docs_over(now);
        let place = now.and_then(|key| self.drawn_in(self.area(false))?.rect(&key));
        match place {
            Some(rect) => {
                let above = docs + if browsing { self.toolbar() } else { 0.0 };
                let tall = (rect.height - above).max(0.0);
                (LogicalSize::new(rect.width, tall), rect.x, rect.y + above)
            }
            None => (
                LogicalSize::new(size.width, (size.height - docs).max(0.0)),
                left,
                top + docs,
            ),
        }
    }

    /// The tabs' part of the window: a page's under its toolbar (`nav`, with the page's find row
    /// while it is open), a terminal's under the strip.
    pub(super) fn area(&self, nav: bool) -> (LogicalSize<f64>, f64, f64) {
        let native = &self.frame.native;
        let size = native.inner_size().to_logical::<f64>(native.scale_factor());
        let left = self.left();
        let top = self.top() + if nav { self.toolbar() } else { 0.0 };
        let tall = size.height - top - self.foot();
        (
            LogicalSize::new((size.width - left).max(0.0), tall.max(0.0)),
            left,
            top,
        )
    }

    /// The strip along the top, what is shown under it, and the rest beside, out of sight.
    pub(in super::super) fn layout(&self) {
        self.size_limits();
        let (size, left, top) = self.area(false);
        let width = size.width + left;
        // The open menu has the whole window, the address field's suggestions the pages' part:
        // the pages stand aside, still rendering.
        let over = self.covered() || self.typing;
        // Split, the window shows the shown tab's tree, each pane in its place (while a carried
        // tab stands where it would land, as that landing lays them out); the one in use has
        // the toolbar. All stay under a list the strip opens over them.
        let split = self.drawn_in((size, left, top));
        let raised = self.stack(split.as_ref().map_or(0, |panes| panes.dividers.len()));
        let panes = super::super::split::under(split, over, raised);
        if let Some(strip) = &self.strip {
            let height = if self.covered() {
                top + size.height
            } else {
                top
            };
            pin(strip, LogicalSize::new(width, height));
        }
        let in_use = self.shown_key();
        let used = in_use.and_then(|key| panes.as_ref()?.rect(&key));
        let browser = self.visible_browser();
        let nav = browser.and_then(|key| panes.as_ref()?.rect(&key));
        self.place_nav(nav.or(used), (left, top, size), panes.is_none());
        // An open menu leaves the side in place: the strip, clear but for the menu, lies over it.
        self.place_side(size.height, top);
        self.place_status();
        // Where the strip lies over the pages, they stay under an open menu.
        let over = over && !raised;
        if let Some(web) = &self.web {
            let toolbar = self.toolbar();
            let pages: Vec<super::super::tabs::Pane> = match &panes {
                Some(panes) => (panes.panes.iter())
                    .filter_map(|(key, rect)| match key {
                        Key::Web(id) => {
                            let above = if Some(*key) == browser { toolbar } else { 0.0 };
                            let above = above + self.docs_over(Some(*key));
                            let tall = (rect.height - above).max(0.0);
                            Some((
                                *id,
                                LogicalSize::new(rect.width, tall),
                                rect.x,
                                rect.y + above,
                            ))
                        }
                        Key::Term(_) => None,
                    })
                    .collect(),
                None if self.shown == Shown::Web && !over => {
                    let (size, left, top) = self.area(self.nav.is_some());
                    let docs = self.docs_over(in_use);
                    let size = LogicalSize::new(size.width, (size.height - docs).max(0.0));
                    vec![(web.active_id(), size, left, top + docs)]
                }
                None => vec![],
            };
            let (whole, _, under) = self.area(self.nav.is_some());
            web.layout(&pages, whole, under);
        }
        // A divider held, or a carried tab standing where it would land: each terminal keeps
        // its grid until it is let go (`TermView::hold`).
        let held = self.dragging() || self.previewing();
        for open in &self.terms {
            open.face.hold(held);
            let key = Key::Term(open.id);
            let spot = match &panes {
                Some(panes) => panes.rect(&key),
                None => (self.shown == Shown::Term(open.id) && !over).then_some(Rect::new(
                    left,
                    top,
                    size.width,
                    size.height,
                )),
            };
            let docs = self.docs_over(Some(key));
            let row = self.find_under(open.id);
            match spot {
                Some(rect) => open.face.place(
                    rect.x,
                    rect.y + docs,
                    LogicalSize::new(rect.width, (rect.height - docs - row).max(0.0)),
                    true,
                ),
                None => open.face.place(-(width + 100.0), top, size, false),
            }
        }
        self.place_lines(panes.as_ref(), width);
        self.place_docs(panes.as_ref(), (left, size.width, top), over);
        self.hush();
    }

    /// The browser's toolbar placed: over the page shown (in its pane, `used`, when the tab is
    /// split: `whole_tab` false), across the window with no tab shown, or the find row alone
    /// under a terminal; else out of sight. `size` is the tabs' part, from `left` and `top`.
    fn place_nav(
        &self,
        used: Option<Rect>,
        (left, top, size): (f64, f64, LogicalSize<f64>),
        whole_tab: bool,
    ) {
        let width = size.width + left;
        let browser = self.visible_browser();
        let in_use = browser.or_else(|| self.shown_key());
        let Some(nav) = &self.nav else {
            return;
        };
        // Over a page, its toolbar; under a terminal, the find row alone, while it is open.
        let whole = Rect::new(left, top, size.width, size.height);
        let row = self.term_row(used, whole);
        let blank = self.blank();
        let x = if browser.is_some() || blank {
            used.map_or(left, |rect| rect.x)
        } else {
            -(width + 100.0)
        };
        let tall = if self.typing || blank {
            size.height
        } else {
            self.toolbar()
        };
        let wide = match (blank, used) {
            (false, Some(rect)) => rect.width,
            _ => size.width,
        };
        let under = used.map_or(top, |rect| rect.y) + self.docs_over(in_use);
        let at = row.unwrap_or_else(|| Rect::new(x, under, wide, tall));
        super::super::platform::bound(nav, LogicalSize::new(at.width, at.height), at.x, at.y);
        // Over a whole page it stretches with the window as the window resizes; over one
        // pane of a split, or under a terminal, it keeps its place until the layout after.
        let follow = match (whole_tab, row.is_none()) {
            (_, false) => Some(super::super::platform::Follow::Still),
            (true, true) => Some(super::super::platform::Follow::Top),
            (false, true) => None,
        };
        if let Some(follow) = follow {
            super::super::platform::follow(nav, follow);
        }
    }

    /// The views over the pages, the last on top: the toolbar while its suggestions are open,
    /// the dividers of the tree shown (`lines` of them), and the strip. Whether the strip lies
    /// over the pages.
    fn stack(&self, lines: usize) -> bool {
        // Bottom to top over the pages: the documents' row, the browser's toolbar, then the
        // dividers (over the toolbar of a pane beside them), then the strip. While the person
        // types an address, the toolbar and its suggestions lie over the dividers instead.
        let mut over: Vec<&wry::WebView> = Vec::with_capacity(4 + lines);
        over.extend(&self.docs);
        over.extend(&self.chats);
        if let (Some(nav), false) = (&self.nav, self.typing) {
            over.push(nav);
        }
        over.extend(self.lines_shown(lines));
        if let (Some(nav), true) = (&self.nav, self.typing) {
            over.push(nav);
        }
        let Some(strip) = &self.strip else {
            return false;
        };
        over.push(strip);
        super::super::platform::stack(&over)
    }
}
