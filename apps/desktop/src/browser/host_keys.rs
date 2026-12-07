//! Keyboard shortcut actions adapted to the same tab and project operations as clicks.

use super::{On, act};
use crate::browser::deck::Deck;
use crate::browser::strip::{Click, Key, Keyed};
use crate::browser::{Asked, Heard};

impl On<'_> {
    /// Outer work tabs keep their focus and close all their panes together.
    pub(super) fn work_clicked(&mut self, said: &str) -> bool {
        let Some((verb, key)) = said
            .strip_prefix("work ")
            .and_then(|rest| rest.split_once(' '))
        else {
            return false;
        };
        let Some(key) = Key::parse(key) else {
            return false;
        };
        // The project that holds it, as the layout told it: shared, not copied.
        let arranged = self.shared.arranged_here();
        let name = key.name();
        let tabs = (arranged.values())
            .find(|space| crate::browser::session::tab_of(space, &name).is_some())
            .map_or(&[][..], |space| space.tabs.as_slice());
        match verb {
            "show" => self.clicked(&format!(
                "show {}",
                crate::browser::session::work_focus(tabs, key).name()
            )),
            "close" => {
                let members = crate::browser::session::holding(tabs, &name)
                    .filter(|tab| crate::browser::session::is_work(tab))
                    .map_or_else(
                        || vec![key],
                        |tab| tab.all.iter().filter_map(|pane| Key::parse(pane)).collect(),
                    );
                self.close_all(members, true);
            }
            "terminal" => {
                if let Some(terminal) =
                    crate::browser::session::holding(tabs, &name).and_then(|tab| {
                        tab.tree
                            .visible()
                            .iter()
                            .chain(tab.all.iter())
                            .filter_map(|key| Key::parse(key))
                            .find(|key| key.kind() == "term")
                    })
                {
                    self.clicked(&format!("show {}", terminal.name()));
                } else if let Some(open) = self.deck.as_ref()
                    && open.shown_key() == Some(key)
                {
                    let group = open.shown_project(self.shared);
                    self.shared
                        .heard(&group, Heard::Asked(Asked::Terminal(None)));
                }
            }
            _ => return false,
        }
        true
    }

    /// A shortcut's doing (shortcuts.rs) that no button of the strip does.
    pub(super) fn keyed(&mut self, keyed: Keyed) {
        let Some(open) = self.deck.as_mut() else {
            return;
        };
        let listed = open.listing(self.shared);
        let shown = listed.iter().position(|tab| tab.shown);
        let group = open.shown_project(self.shared);
        // The tabs the person sees listed: the project's shown, and the window's own (of none).
        // A session's documents are not listed: from one of them, the keys go from its session.
        let led = open.led(self.shared, &listed);
        let tabs: Vec<Key> = Deck::project_tabs(&listed, &group)
            .filter(|tab| !led.contains_key(&tab.id))
            .filter_map(|tab| Key::parse(&tab.id))
            .collect();
        let here = shown
            .and_then(|at| listed.get(at))
            .map(|tab| led.get(&tab.id).unwrap_or(&tab.id))
            .and_then(|id| tabs.iter().position(|key| key.name() == *id));
        let step = |forward: bool| {
            let count = tabs.len();
            let at = match (here, forward) {
                (Some(at), true) => (at + 1) % count.max(1),
                (Some(at), false) => (at + count.max(1) - 1) % count.max(1),
                (None, _) => 0,
            };
            tabs.get(at).copied()
        };
        let asked = |asked: Asked| self.shared.heard(&group, Heard::Asked(asked));
        let show = match keyed {
            Keyed::Tab(at) => tabs.get(usize::from(at) - 1).copied(),
            Keyed::LastTab => tabs.last().copied(),
            Keyed::Next => step(true),
            Keyed::Previous => step(false),
            Keyed::NewWindow => return asked(Asked::Window),
            Keyed::NewPage => return asked(Asked::Page(None)),
            Keyed::NewTerminal => return asked(Asked::Terminal(None)),
            Keyed::ShowTerminal => return self.show_terminal(),
            Keyed::NewWorkSession => return asked(Asked::WorkSession),
            Keyed::NewBoard => return asked(Asked::Board),
            Keyed::OpenChat => return self.open_chat(),
            Keyed::NewKind(kind) => return asked(Asked::Kind(kind)),
            Keyed::Close => {
                if let Some(key) = shown.and_then(|at| Key::parse(&listed.get(at)?.id)) {
                    self.close(key);
                }
                return;
            }
            Keyed::Reopen => {
                use crate::browser::strip::State;
                let rows = open.rows(self.shared);
                let closed =
                    (rows.iter()).find(|row| matches!(row.state, State::Closed | State::Hidden));
                if let Some(at) = closed.map(|row| row.at) {
                    self.visit(at);
                }
                return;
            }
            Keyed::Find => return open.find_tab(self.shared),
            Keyed::FindText(step) => return open.find_text(step),
            Keyed::Address => return open.keyed_in_strip("address"),
            Keyed::Size => return open.keyed_in_strip("size"),
            Keyed::Split => return self.split_view(),
            Keyed::SplitNew(side) => return self.split_new(side, Asked::Terminal(None)),
            Keyed::Toward(side) => return self.pane_to(Some(side), true),
            Keyed::Pane(forward) => return self.pane_to(None, forward),
            Keyed::Resize(side, far) => return self.resize_pane(side, far),
            Keyed::Equalize => return self.equalize(),
            Keyed::Zoom => return self.zoom(),
            Keyed::PaneOut => {
                if let Some(key) = open.shown_key().filter(|key| open.goes_out(*key)) {
                    self.pane_out(key);
                    if let Some(open) = self.deck.as_ref() {
                        open.refresh(self.shared);
                    }
                }
                return;
            }
            Keyed::Settings(place) => return self.settings_at(place),
            Keyed::Projects => return open.keyed_in_strip("projects"),
            Keyed::Search => return open.keyed_in_strip("search"),
            Keyed::OpenFolder => return self.open_folder(),
            Keyed::CloseProject => {
                let shown = crate::lock(&self.shared.scope).shown().to_string();
                return self.close_project(&shown);
            }
        };
        let key = show.map(|key| {
            let arranged = self.shared.arranged_here();
            arranged.get(&group).map_or(key, |space| {
                crate::browser::session::work_focus(&space.tabs, key)
            })
        });
        if let Some(key) = key
            && act(self.deck, Click::Show(key), self.shared).is_ok()
            && let Some(open) = self.deck.as_ref()
        {
            open.focus_shown();
        }
    }
}
