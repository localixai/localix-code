//! What is done to the window's tabs by their keys, the person's clicks on the strip and the
//! agent's calls alike, and the tabs as both read them.

use wry::WebView;

use super::super::host::{CenterDid, Heard, NAV_PAGE, STRIP, Shared, TABS};
use super::super::strip::{Click, Key};
use super::{Deck, Menu, Shown};

impl Deck {
    /// Show or close the tab `click` names; why not, when it is not there.
    pub(crate) fn act(&mut self, click: Click, shared: &Shared) -> Result<(), String> {
        use Click::{Clear, Events, History, Listed, Search, Unmenu};
        let (key, closing) = match click {
            Click::Show(key) => (key, false),
            Click::Close(key) => (key, true),
            History | Events | Listed | Unmenu | Click::Event(..) | Clear | Search => {
                self.menu_click(click, shared);
                return Ok(());
            }
            // The host's: what the offer bar's button does.
            Click::Offer(_) => return Ok(()),
            Click::Drag => {
                let _ = self.frame.native.drag_window();
                return Ok(());
            }
            // The host's: the window's presence, a tab built on the event loop, the history's entry.
            Click::Collapse
            | Click::Quit
            | Click::Visit(_)
            | Click::NewTab(..)
            | Click::Projects(..)
            | Click::Project(_)
            | Click::More(..)
            | Click::Tabs(..)
            | Click::Menu(..)
            | Click::Key(_)
            | Click::Agent(_)
            | Click::Glass(_) => return Ok(()),
            Click::Side => {
                self.slide_side(shared);
                return Ok(());
            }
            Click::SideGit => {
                self.show_git(shared);
                return Ok(());
            }
            // The host's: laid out without a refresh while the edge is dragged.
            Click::SideWidth(..)
            | Click::SplitMove(..)
            | Click::SplitEven(_)
            | Click::Move(..)
            | Click::Place(..) => return Ok(()),
            Click::Zoom => {
                let native = &self.frame.native;
                native.set_maximized(!native.is_maximized());
                return Ok(());
            }
        };
        self.menu = None;
        // The agent shows a terminal the person closed: a tab again.
        if let (false, Key(id)) = (closing, key) {
            self.unhide_term(id);
        }
        if !self.there(key) {
            let ids: Vec<String> = self.listing(shared).into_iter().map(|tab| tab.id).collect();
            return Err(format!(
                "there is no tab {}: the tabs are {}",
                key.name(),
                ids.join(", ")
            ));
        }
        if closing {
            self.stay_by(key, shared);
        }
        let Key(id) = key;
        if closing {
            // The last tab closed leaves the window: its start of a new tab shows.
            self.hide_term(id);
        } else {
            self.show(Shown::Term(id));
        }
        Ok(())
    }

    /// Tab `key` is about to close: shown, the window stays in its session, on the other half
    /// of a split or the next of its documents.
    fn stay_by(&mut self, key: Key, shared: &Shared) {
        if self.shown_key() == Some(key)
            && let Some(next) = self.after_closed(key).filter(|next| self.there(*next))
        {
            let _ = self.act(Click::Show(next), shared);
        }
    }

    /// A click on the menus: one opens or closes, or the Event Center's button is chosen.
    fn menu_click(&mut self, click: Click, shared: &Shared) {
        match click {
            Click::History => {
                self.toggle(Menu::History);
            }
            // Opened: all it shows is seen.
            Click::Events => {
                if self.toggle(Menu::Events) {
                    shared.heard("", Heard::Center(CenterDid::Opened));
                }
            }
            Click::Listed => {
                if self.menu != Some(Menu::Events) {
                    self.menu = Some(Menu::Events);
                    shared.heard("", Heard::Center(CenterDid::Opened));
                }
            }
            Click::Event(event, button) => {
                self.menu = None;
                let button = usize::from(button);
                shared.heard("", Heard::Center(CenterDid::Chose { event, button }));
            }
            // Cleared: the list stays open, empty.
            Click::Clear => shared.heard("", Heard::Center(CenterDid::Cleared)),
            Click::Unmenu => self.menu = None,
            // Opened, not toggled: the page closes it with `unmenu`.
            Click::Search => self.menu = Some(Menu::Search),
            // Not a menu's.
            Click::Show(_)
            | Click::Visit(_)
            | Click::Close(_)
            | Click::Offer(_)
            | Click::SplitMove(..)
            | Click::SplitEven(_)
            | Click::Move(..)
            | Click::Place(..)
            | Click::Drag
            | Click::Zoom
            | Click::Collapse
            | Click::Quit
            | Click::Side
            | Click::SideGit
            | Click::SideWidth(..)
            | Click::NewTab(..)
            | Click::Projects(..)
            | Click::Project(_)
            | Click::More(..)
            | Click::Tabs(..)
            | Click::Menu(..)
            | Click::Key(_)
            | Click::Agent(_)
            | Click::Glass(_) => {}
        }
    }

    /// The person's settings, taken by the window and its own pages (never the browser's).
    pub(crate) fn restyle(&mut self, settings: &super::super::settings::Settings) {
        let script = super::super::settings::look_script(settings);
        let parts = [
            &self.strip,
            &self.side,
            &self.nav,
            &self.docs,
            &self.chats,
            &self.status,
        ]
        .into_iter()
        .flatten();
        for page in parts.chain(&self.lines) {
            let _ = page.evaluate_script(&script);
        }
        for open in &self.terms {
            match &open.face {
                crate::browser::panel::Face::Page(page) => drop(page.evaluate_script(&script)),
                crate::browser::panel::Face::Term(view) => view.restyle(),
            }
        }
        self.frame.restyle(settings.theme);
    }

    /// A shortcut's doing in the strip's page: what a click there would do, the keyboard given to
    /// the strip first.
    pub(crate) fn keyed_in_strip(&self, what: &str) {
        if let Some(view) = &self.strip {
            let _ = view.focus();
            let _ = view.evaluate_script(&format!("K({})", serde_json::json!(what)));
        }
    }

    /// Menu `menu` opens, or closes when it is the one open; whether it is open now.
    fn toggle(&mut self, menu: Menu) -> bool {
        self.menu = (self.menu != Some(menu)).then_some(menu);
        self.menu.is_some()
    }

    /// Panel `id`'s page, or the strip's (`STRIP`).
    pub(crate) fn page(&self, id: u32) -> Option<&WebView> {
        match id {
            STRIP => self.strip.as_ref(),
            TABS => self.side.as_ref().or(self.strip.as_ref()),
            NAV_PAGE => self.nav.as_ref(),
            id => self.term(id).and_then(|open| open.face.page()),
        }
    }

    /// The window's glass under what the strip lifts over the pages, or none.
    pub(crate) fn glass(&self, under: Option<super::super::strip::Under>) {
        // Under what is lifted: the dialog, the search and the menus, all the strip's.
        if let (Some(pane), Some(view)) = (&self.pane, &self.strip) {
            pane.place(view, under, &self.frame);
        }
    }

    /// The person picks one of `items` from the system's menu at `at` (the strip's points).
    /// The item `marked`, if any, is shown as the one chosen now.
    pub(crate) fn choose(
        &self,
        at: (f64, f64),
        items: &[&str],
        marked: Option<usize>,
    ) -> Option<usize> {
        let strip = self.strip.as_ref()?;
        super::super::platform::choose(strip, at, items, marked)
    }

    /// The person picks from `entries` (with lines, submenus, pictures) in the system's menu at
    /// `at` (the strip's points): the place of the item picked among them.
    pub(crate) fn pick(
        &self,
        at: (f64, f64),
        entries: &[super::super::choice::Entry],
    ) -> Option<usize> {
        let strip = self.strip.as_ref()?;
        super::super::platform::show(strip, at, entries, false)
    }
}
