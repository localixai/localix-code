//! The window's layout: the strip along the top, the tabs' column (the side) down the left under
//! it, what is shown beside that, the rest out of sight, and the strip and the side told what the
//! window holds. While the history menu is open the strip takes the whole window.

use tao::dpi::LogicalSize;

use super::super::platform::pin;
use super::super::strip::{BAR, HEIGHT, Key, STATUS};
use super::{Deck, Shown};
use crate::layout::geometry::Rect;

impl Deck {
    /// The keys go to the tab shown, after the person switched to it themselves (with no tab
    /// shown, to the start of a new one): never while the window is not the key window (an
    /// agent's switch, or another app in front), or while a menu is open.
    pub(in super::super) fn focus_shown(&self) {
        if !self.frame.is_key() {
            return;
        }
        // The welcome takes them while it is up: its keys (Escape, the arrows) are the person's.
        if let Some(welcome) = &self.welcome {
            let _ = welcome.focus();
            return;
        }
        if self.covered() {
            return;
        }
        if let Shown::Term(id) = self.shown
            && let Some(open) = self.term(id)
        {
            return open.face.focus();
        }
        // No tab shown: the start of a new one takes them, never a tab out of sight.
        if let Some(view) = self.nav.as_ref().filter(|_| self.blank()) {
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
        let on = self.welcome.is_some() || (self.strip.is_some() && super::super::dialog::up());
        for open in &self.terms {
            open.face.hush(on);
        }
        for view in (self.side.iter())
            .chain(&self.nav)
            .chain(&self.docs)
            .chain(&self.chats)
            .chain(&self.status)
        {
            super::super::hush::set(view, on);
        }
    }

    /// Whether the window's tabs are covered: a menu is open or a dialog is up, which the strip
    /// draws over the whole window, or the welcome lies over it all.
    pub(super) fn covered(&self) -> bool {
        self.menu.is_some()
            || self.welcome.is_some()
            || (self.strip.is_some() && super::super::dialog::up())
    }

    /// localixd told the settings it keeps: the main window's welcome, while it waits for that
    /// answer, laid over all the window holds when it is due (welcome.rs).
    pub(in super::super) fn welcome_late(&mut self) {
        if !self.welcome_awaited || self.welcome.is_some() || !super::super::welcome::awaited() {
            return;
        }
        match super::super::welcome::view(&self.frame.native, &self.proxy) {
            Ok(None) => {}
            Ok(Some(view)) => {
                self.welcome = Some(view);
                self.layout();
            }
            Err(why) => log::warn!("welcome: its page was not made: {why}"),
        }
    }

    /// The welcome is done (welcome.rs): its page let go, and what the window holds back in reach
    /// and in use. That it was seen is kept by localixd (`host_dispatch`).
    pub(in super::super) fn welcomed(&mut self) {
        self.welcome = None;
        self.layout();
        self.focus_shown();
    }

    /// How tall the strip is: its bar, and the tabs' row where there is no side.
    pub(in super::super) fn top(&self) -> f64 {
        if self.strip.is_none() {
            return 0.0;
        }
        if self.side.is_some() { BAR } else { HEIGHT }
    }

    /// Where the pane of tab `key` begins in the window: the top left of its place in a split
    /// tab, else of the tabs' whole part.
    pub(super) fn pane_origin(&self, key: Option<Key>) -> (f64, f64) {
        let (_, left, top) = self.area();
        let rect = key.and_then(|key| self.panes()?.rect(&key));
        rect.map_or((left, top), |rect| (rect.x, rect.y))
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

    /// The tabs' part of the window: under the strip, beside the side, over the status bar.
    pub(super) fn area(&self) -> (LogicalSize<f64>, f64, f64) {
        let native = &self.frame.native;
        let size = native.inner_size().to_logical::<f64>(native.scale_factor());
        let left = self.left();
        let top = self.top();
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
        let (size, left, top) = self.area();
        let width = size.width + left;
        // The open menu has the whole window: the tabs stand aside, still rendering.
        let over = self.covered();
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
        // The welcome over the whole window, the strip's bar and the status bar too.
        if let Some(welcome) = &self.welcome {
            pin(
                welcome,
                LogicalSize::new(width, top + size.height + self.foot()),
            );
        }
        let in_use = self.shown_key();
        let used = in_use.and_then(|key| panes.as_ref()?.rect(&key));
        self.place_nav(used, (left, top, size));
        // An open menu leaves the side in place: the strip, clear but for the menu, lies over it.
        self.place_side(size.height, top);
        self.place_status();
        // Where the strip lies over the pages, they stay under an open menu.
        let over = over && !raised;
        // A divider held, or a carried tab standing where it would land: each terminal keeps
        // its grid until it is let go (`TermView::hold`).
        let held = self.dragging() || self.previewing();
        for open in &self.terms {
            open.face.hold(held);
            let key = Key(open.id);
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

    /// The view under the strip placed: the find row alone across the foot of the terminal
    /// shown (in its pane, `used`, when the tab is split), or the start of a new tab across the
    /// tabs' part with no tab shown; else out of sight. `size` is the tabs' part, from `left` and
    /// `top`.
    fn place_nav(&self, used: Option<Rect>, (left, top, size): (f64, f64, LogicalSize<f64>)) {
        let Some(nav) = &self.nav else {
            return;
        };
        let whole = Rect::new(left, top, size.width, size.height);
        let at = match (self.term_row(used, whole), self.blank()) {
            (Some(row), _) => row,
            (None, true) => whole,
            (None, false) => Rect::new(-(size.width + left + 100.0), top, size.width, size.height),
        };
        super::super::platform::bound(nav, LogicalSize::new(at.width, at.height), at.x, at.y);
        // Across the tabs' part it stretches with the window as the window resizes; under a
        // terminal it keeps its place until the layout after.
        let follow = if at == whole {
            super::super::platform::Follow::Top
        } else {
            super::super::platform::Follow::Still
        };
        super::super::platform::follow(nav, follow);
    }

    /// The views over the tabs, the last on top: the documents' rows, the view under the strip,
    /// the dividers of the tree shown (`lines` of them), and the strip. Whether the strip lies
    /// over the tabs.
    fn stack(&self, lines: usize) -> bool {
        let mut over: Vec<&wry::WebView> = Vec::with_capacity(4 + lines);
        over.extend(&self.docs);
        over.extend(&self.chats);
        over.extend(&self.nav);
        over.extend(self.lines_shown(lines));
        let Some(strip) = &self.strip else {
            return false;
        };
        over.push(strip);
        over.extend(&self.welcome);
        super::super::platform::stack(&over)
    }
}
