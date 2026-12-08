//! What the loop does with the person's clicks and the window's presence: a tab shown or closed,
//! the history menu's entry, an event of the window's state.

use serde_json::Value;

use super::super::presence::{Presenter, Stage};
use super::super::{Asked, Heard, Shared};
use super::On;
use crate::browser::deck::{Deck, Revisit};
use crate::browser::presence::Event as Presence;
use crate::browser::strip::{Click, Key, Tool, click};

impl On<'_> {
    /// The window's presenter, and the stage it works on: the window in use.
    fn staged(&mut self) -> (&mut Presenter, Stage<'_>) {
        let stage = Stage {
            deck: &mut *self.deck,
        };
        (&mut *self.presenter, stage)
    }

    /// `event` for the window's presence.
    pub(super) fn presence(&mut self, event: Presence) {
        let (presenter, mut stage) = self.staged();
        presenter.event(event, &mut stage);
    }

    /// The person opened the app: the window comes back; with nothing open yet, an empty one,
    /// its start of a new tab.
    pub(super) fn opened(&mut self) {
        if self.deck.is_none() {
            match Deck::empty((self.target, self.steps), self.shared, self.proxy) {
                Ok(deck) => {
                    deck.refresh(self.shared);
                    deck.frame.focus();
                    *self.deck = Some(deck);
                }
                Err(why) => log::warn!("no window for the person: {why}"),
            }
        }
        let (presenter, mut stage) = self.staged();
        presenter.opened(&mut stage);
    }

    /// Whether `said` is one of what a drag sends a frame at a time (the side's edge, the line
    /// between the halves, the strip's glass): it changes no tab
    /// shown, so the window is neither kept on its project nor drawn again for it.
    pub(super) fn streamed(said: &str) -> bool {
        matches!(
            click(said),
            Some(Click::SideWidth(..) | Click::SplitMove(..) | Click::Glass(_))
        )
    }

    /// The person's click. Closing the last tab leaves the window, with its start of a new tab.
    pub(super) fn clicked(&mut self, said: &str) {
        if self.git_said(said) {
            return;
        }
        if self.work_clicked(said) {
            return;
        }
        if let Some((answer, given)) = crate::browser::dialog::said(said) {
            return self.dialog_answered(answer, &given);
        }
        if said == crate::browser::updates::CHECK {
            return self.check_for_updates();
        }
        #[cfg(target_os = "macos")]
        if said == crate::browser::app_menu::SUPPORT {
            crate::browser::platform::open_web(crate::browser::app_menu::SUPPORT_URL);
            return;
        }
        if let Some((key, words)) = crate::browser::strip::naming(said) {
            return (self.shared).heard(&key.name(), Heard::Named(&words));
        }
        match click(said) {
            Some(Click::Visit(at)) => return self.visit(at),
            Some(Click::Offer(take)) => return self.offer(take),
            Some(Click::Collapse) => return self.presence(Presence::Collapse),
            Some(Click::Quit) => return self.shared.heard("", Heard::Quit),
            Some(Click::NewTab(x, y)) => return self.add_work_content(x, y),
            Some(Click::Projects(x, y)) => return self.project_menu(x, y),
            Some(Click::Project(at)) => return self.project_at(at),
            Some(Click::Tabs(x, y)) => return self.tabs_menu(x, y),
            // Once a frame while the edge is dragged: laid out, nothing redrawn but at the end.
            Some(Click::SideWidth(width, done)) => {
                if let Some(open) = self.deck.as_mut() {
                    open.size_side(f64::from(width), done, self.shared);
                }
                return;
            }
            Some(Click::SplitMove(at, moved, done)) => {
                let held = (self.deck.as_mut()).and_then(|open| open.drag_split(at, moved, done));
                return self.split_sized(held);
            }
            // The list shows the move already: the layout keeps it, and tells the window back.
            Some(Click::Move(key, before)) => {
                let before = before.map(|before| before.name());
                let moved = Heard::Moved {
                    before: before.as_deref(),
                    window: None,
                };
                self.shared.heard(&key.name(), moved);
                return;
            }
            // A document carried along its row: its session keeps the order.
            Some(Click::Place(key, before)) => {
                let before = before.map(|before| before.name());
                (self.shared).heard(&key.name(), Heard::Placed(before.as_deref()));
                return;
            }
            Some(Click::SplitEven(at)) => {
                let held = (self.deck.as_mut()).and_then(|open| open.split_even(at));
                return self.split_sized(held);
            }
            Some(Click::More(x, y, held)) => return self.more_menu(x, y, held),
            // GTK lays the strip and the pages in a column, so the strip's own list could only
            // take the pages' place: the history is the system's menu there.
            #[cfg(not(target_os = "macos"))]
            Some(Click::History) => return self.history_menu(),
            Some(Click::Menu(key, x, y)) => return self.tab_menu(key, (x, y)),
            Some(Click::Key(keyed)) => return self.keyed(keyed),
            Some(Click::Agent(id)) => return self.start_agent(id),
            // The strip says it on its own refreshes: answered without one.
            Some(Click::Glass(under)) => {
                if let Some(open) = self.deck.as_ref() {
                    open.glass(under);
                }
                return;
            }
            _ => {}
        }
        match click(said) {
            Some(Click::Close(key)) => self.close(key),
            Some(said) => {
                let shows = matches!(said, Click::Show(_));
                if act(self.deck, said, self.shared).is_ok()
                    && shows
                    && let Some(open) = self.deck.as_ref()
                {
                    open.focus_shown();
                }
            }
            None => {}
        }
    }

    /// The person closed this window (not the main one): each of its tabs closes as the person
    /// closing it would, and whoever works in it is told; then the window goes.
    pub(super) fn close_window(&mut self) {
        let keys = self.deck.as_ref().map(Deck::keys).unwrap_or_default();
        // Not drawn: its window is about to go.
        self.close_all(keys, false);
        self.tree_left();
        *self.deck = None;
    }

    /// The person closes tab `key`, and whoever works in it is told.
    pub(super) fn close(&mut self, key: Key) {
        self.close_all([key], true);
    }

    /// The person closes tabs `keys` one after another, each told to whoever works in it; the
    /// window is drawn once after them all (`draw`), not once per tab.
    pub(super) fn close_all(&mut self, keys: impl IntoIterator<Item = Key>, draw: bool) {
        for key in keys {
            let closed = match self.deck.as_mut() {
                Some(open) => open.act(Click::Close(key), self.shared),
                None => Err("the window is not open".to_string()),
            };
            if closed.is_ok() {
                if key.kind() == "settings" {
                    self.settings_closed();
                    self.arranged_here();
                }
                let what = crate::browser::told::closed(key.kind());
                self.shared.heard(&key.name(), Heard::Closed(what));
            }
        }
        if draw && let Some(open) = self.deck.as_ref() {
            open.refresh(self.shared);
        }
    }

    /// "»": the system's menu under it, the buttons the strip had no room for; the one picked
    /// does as its button would, its own menu (if any) under "»".
    fn more_menu(&mut self, x: u32, y: u32, held: u8) {
        let Some(open) = self.deck.as_ref() else {
            return;
        };
        let tools: Vec<Tool> = Tool::ALL
            .into_iter()
            .filter(|tool| held & tool.bit() != 0)
            .collect();
        let labels: Vec<&str> = tools.iter().map(|tool| tool.label()).collect();
        let at = (f64::from(x), f64::from(y));
        match open.choose(at, &labels, None).and_then(|at| tools.get(at)) {
            Some(Tool::Chat) => self.clicked("key open chat"),
            Some(Tool::Board) => self.clicked("key new board"),
            Some(Tool::Events) => self.clicked("events"),
            Some(Tool::History) => self.clicked("history"),
            None => {}
        }
    }

    /// The history as the system's menu, newest first; an entry picked is shown again.
    #[cfg(not(target_os = "macos"))]
    fn history_menu(&mut self) {
        use crate::browser::strip::State;
        let Some(open) = self.deck.as_ref() else {
            return;
        };
        let rows = open.rows(self.shared);
        let labels: Vec<String> = rows
            .iter()
            .map(|row| match row.state {
                State::Open => row.title.clone(),
                State::Hidden => format!("{} \u{2014} closed \u{b7} still running", row.title),
                State::Ended => format!("{} \u{2014} ended", row.title),
                State::Closed => format!("{} \u{2014} closed", row.title),
            })
            .collect();
        let mut items: Vec<&str> = labels.iter().map(String::as_str).collect();
        if items.is_empty() {
            items.push("No tabs yet");
        }
        if let Some(row) = open
            .choose((0.0, 0.0), &items, None)
            .and_then(|at| rows.get(at))
        {
            self.visit(row.at);
        }
    }

    /// Row `at` of the shown project's history shown again: an open tab here, else the app
    /// opens it again (a page at its address, a terminal in its folder, the board).
    pub(super) fn visit(&mut self, at: i64) {
        let Some(open) = self.deck.as_mut() else {
            return;
        };
        let project = open.shown_project(self.shared);
        let past = (crate::lock(&self.shared.ledgers).get(&project))
            .and_then(|ledger| ledger.tabs.iter().find(|past| past.row == at).cloned());
        let again = match past {
            Some(past) => open.revisit(&past),
            None => Revisit::Again(at),
        };
        if let Revisit::Again(row) = again {
            self.shared.heard(&project, Heard::Asked(Asked::Again(row)));
        }
        open.refresh(self.shared);
    }

    /// For checks: `script` in a panel's page, or in a part of the strip's (`STRIP`…), its
    /// value the reply.
    pub(super) fn peek(
        &self,
        panel: u32,
        script: &str,
        reply: &std::sync::mpsc::SyncSender<Result<Value, String>>,
    ) {
        let answer = reply.clone();
        let answered = move |value: String| {
            let value = serde_json::from_str(&value).unwrap_or(Value::String(value));
            let _ = answer.send(Ok(value));
        };
        let refused = match self.deck.as_ref().and_then(|open| open.page(panel)) {
            Some(page) => page
                .evaluate_script_with_callback(script, answered)
                .err()
                .map(|why| why.to_string()),
            None => Some("the window is closed".to_string()),
        };
        if let Some(why) = refused {
            let _ = reply.send(Err(why));
        }
    }
}

/// Show or close the tab `said` names.
pub(super) fn act(deck: &mut Option<Deck>, said: Click, shared: &Shared) -> Result<(), String> {
    let open = deck.as_mut().ok_or("the window is not open")?;
    open.act(said, shared)?;
    open.refresh(shared);
    Ok(())
}
