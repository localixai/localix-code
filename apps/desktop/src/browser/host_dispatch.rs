//! Commands carried out in one native window; every refusal is sent to its caller.

use std::sync::Arc;
use std::sync::mpsc::SyncSender;

use crate::browser::deck::Deck;
use crate::browser::panel::{self, Opening};
use crate::browser::strip::{Click, Key};
use crate::browser::{Heard, frame, platform, strip};

use super::super::Cmd;
use super::super::commands::Drawn;
use super::{On, act};

#[path = "host_dispatch_term.rs"]
mod term;

impl On<'_> {
    fn nav_clicked(&mut self, said: &str) {
        let Some(open) = self.deck.as_ref() else {
            return;
        };
        let at = open.nav_at();
        self.clicked(&strip::moved(said, at));
    }

    fn row_clicked(&mut self, chats: bool, said: &str) {
        let at = self
            .deck
            .as_ref()
            .map_or((0.0, 0.0), |open| open.docs_at(chats));
        self.clicked(&strip::moved(said, at));
    }

    pub(super) fn command(&mut self, command: Cmd) {
        // How the window is drawn after it (`Drawn`).
        let drawn = command.drawn();
        let streamed = if let Cmd::Clicked(said)
        | Cmd::SideClicked(said)
        | Cmd::NavClicked(said)
        | Cmd::DocsClicked(_, said)
        | Cmd::StatusClicked(said) = &command
        {
            Self::streamed(said) || crate::browser::tree::said(said).is_some()
        } else {
            false
        };
        // What is drawn on the way (the act, the settle after it) is drawn once, at the end.
        let held = drawn == Drawn::Settles && !streamed;
        if let (true, Some(open)) = (held, self.deck.as_ref()) {
            open.hold();
        }
        self.carry_out(command);
        if drawn == Drawn::Told {
            *self.stale = true;
        } else if held {
            *self.stale = false;
            self.settled();
        }
    }

    /// The window kept on the project shown, its split kept, and what it shows drawn again:
    /// once, however many refreshes keeping it asked for on the way.
    pub(super) fn settled(&mut self) {
        if let Some(open) = self.deck.as_ref() {
            open.hold();
        }
        self.settle();
        self.keep_split();
        if let Some(open) = self.deck.as_ref() {
            open.release();
            open.refresh(self.shared);
        }
    }

    /// A click in a part of the window laid `top` points under the strip's view: its points
    /// moved down by that much, so the menus it opens are placed in the strip's view.
    fn clicked_below(&mut self, said: &str, top: fn(&Deck) -> f64) {
        let top = self.deck.as_ref().map_or(0.0, top);
        self.clicked(&strip::moved(said, (0.0, top)));
    }

    fn carry_out(&mut self, command: Cmd) {
        let (shared, proxy) = (self.shared, self.proxy);
        match command {
            Cmd::Panel(opening) => self.panel(opening),
            Cmd::Paint(id) => self.paint(id),
            Cmd::TermProbe(id, probe, reply) => drop(reply.send(self.term_probe(id, probe))),
            Cmd::TermShot(id, reply) => self.term_shot(id, reply),
            Cmd::PanelMenu(id, at, items, above) => self.panel_menu(id, at, &items, above),
            Cmd::Link(url) => term::link(&url),
            Cmd::Outside(path) => term::outside(&path),
            Cmd::CommandEnded(id, code, took) => self.command_ended(id, code, took),
            Cmd::Unpanel(id) => {
                if let Some(open) = self.deck.as_mut() {
                    if let Some(gone) = open.end_term(id) {
                        shared.forget(&[Key(gone)]);
                    }
                    open.refresh(shared);
                }
            }
            Cmd::Titled(id, title) => {
                if let Some(open) = self.deck.as_mut() {
                    open.titled(id, title);
                }
            }
            // Drawn once the turn is over (`told`); what waits is said outside the window too.
            Cmd::Strip => {
                crate::browser::alerts::told(&crate::lock(&shared.center), proxy);
            }
            Cmd::Go(project) => self.go_project(&project),
            Cmd::Light(key) => {
                if let Some(open) = self.deck.as_ref() {
                    open.light(key);
                }
            }
            Cmd::Arranged(_, arranged) => self.arranged(arranged),
            Cmd::Tree(project, news) => {
                if let Some(open) = self.deck.as_ref() {
                    open.tell_tree(self.shared, Some((&project, &news)));
                }
            }
            Cmd::Git(project, to, state) => self.git_told(&project, to, &state),
            // Opened by the loop before it got here (`Windows::open`).
            Cmd::NewWindow(_) => {}
            Cmd::Presence(event) => self.presence(event),
            Cmd::Opened => self.opened(),
            Cmd::Copy(text) => platform::copy(&text),
            Cmd::Presented(reply) => {
                let _ = reply.send(self.presenter.name());
            }
            // Asked on the window, which runs on until the answer comes.
            Cmd::Confirm(question, reply) => self.confirm(&question, reply),
            Cmd::Ask(question, reply) => self.question(&question, reply),
            Cmd::Clicked(said) => self.clicked(&said),
            Cmd::Pressed(window, x, y) => self.pressed(window, x, y),
            // The side's points are the strip's, once moved down by the strip's height: the
            // menus a click there opens are placed in the strip's view.
            Cmd::SideClicked(said) if self.tree_said(&said) || self.side_menu(&said) => {}
            Cmd::SideClicked(said)
                if let Some(picked) = crate::browser::account_row::said(&said) =>
            {
                if let crate::browser::account_row::Picked::Ask(ask) = picked {
                    self.shared.heard("", Heard::Account(ask));
                }
            }
            Cmd::SideClicked(said) => self.clicked_below(&said, Deck::top),
            Cmd::NavClicked(said) => self.nav_clicked(&said),
            Cmd::DocsClicked(chats, said) => self.row_clicked(chats, &said),
            Cmd::StatusClicked(said) => self.clicked_below(&said, Deck::status_top),
            Cmd::Restyle => self.restyled(),
            Cmd::Welcomed => {
                let seen = serde_json::Value::Bool(true);
                let key = crate::browser::settings::daemon::WELCOME_KEY;
                self.shared.heard("", Heard::Setting { key, value: &seen });
                self.on_deck(Deck::welcomed);
            }
            Cmd::DaemonTold => self.on_deck(Deck::welcome_late),
            // Find in a terminal draws itself: the row, the terminal over it.
            Cmd::Seek(seek) => self.on_deck(|open| open.seek(seek)),
            Cmd::Act(said, reply) => self.agent_act(said, &reply),
            Cmd::Listing(reply) => {
                let _ = reply.send(self.deck.as_ref().map(|open| open.listing(shared)));
            }
            Cmd::Keys(reply) => {
                let _ = reply.send(self.deck.as_ref().and_then(Deck::keys_held));
            }
            Cmd::Dressed(reply) => {
                let _ = reply.send(self.deck.as_ref().map(|open| {
                    open.frame.retint();
                    frame::dressed(&open.frame.native)
                }));
            }
            Cmd::Peek {
                panel,
                script,
                reply,
            } => self.peek(panel, &script, &reply),
            // The loop ends before it gets here (host_events.rs).
            Cmd::Exit(_) => {}
        }
    }

    /// `act` on the window in use, if there is one.
    fn on_deck(&mut self, act: impl FnOnce(&mut Deck)) {
        if let Some(open) = self.deck.as_mut() {
            act(open);
        }
    }

    /// The agent shows or closes a tab. One of a project not shown stays out of sight there,
    /// and the project is marked; the window never opens for it.
    fn agent_act(&mut self, said: Click, reply: &SyncSender<Result<(), String>>) {
        if let Click::Show(key) = said
            && self.out_of_sight(&key.name())
        {
            // Its project is not the one shown: the window stays where the person is, and a
            // terminal whose tab they closed is a tab of its project again.
            if let (Key(id), Some(open)) = (key, self.deck.as_mut()) {
                open.unhide_term(id);
                open.refresh(self.shared);
            }
            let _ = reply.send(Ok(()));
            return;
        }
        let _ = reply.send(act(self.deck, said, self.shared));
    }

    /// A command the person typed in terminal `id` ended: news for them, told to the app, where
    /// the rule says they did not see it end (`panel::unattended`), read against this window, the
    /// one the terminal is in if any is, and the setting (Settings, Terminal).
    fn command_ended(&self, id: u32, code: Option<i32>, took: std::time::Duration) {
        let notice = crate::browser::settings::daemon::held()
            .now()
            .command_notice;
        let after = notice.after();
        #[cfg(target_os = "macos")]
        let active = crate::browser::alerts_macos::active();
        #[cfg(not(target_os = "macos"))]
        let active = true;
        let keys = self.deck.as_ref().map(|deck| deck as &dyn panel::Keys);
        if panel::unattended(keys, id, took, after, active) {
            let key = Key(id).name();
            (self.shared).heard(&key, Heard::Unattended { code, took });
        }
    }

    fn panel(&mut self, opening: Opening) {
        let alive = Arc::clone(&opening.3);
        // A terminal or a board of a project not shown opens out of sight there; one that opens
        // beside a tab in sight leaves the window to that tab.
        let key = Key(opening.0).name();
        let aside = crate::lock(&self.shared.scope).take_aside(&key);
        let shown = !self.out_of_sight(&key) && !aside && self.deck.is_some();
        let opened = match self.deck.as_mut() {
            Some(open) => open.add_term(opening, shown, self.proxy),
            None => Deck::for_term((self.target, self.steps), opening, self.shared, self.proxy)
                .map(|open| {
                    *self.deck = Some(open);
                }),
        };
        match (opened, self.deck.as_ref()) {
            (Ok(()), Some(open)) => open.refresh(self.shared),
            _ => alive
                .alive
                .store(false, std::sync::atomic::Ordering::SeqCst),
        }
    }
}

/// A window's own answer to where the person looks: what it shows, and whether the system made
/// it the key window.
impl panel::Keys for Deck {
    fn in_sight(&self, id: u32) -> bool {
        let key = Key(id);
        self.shown_key() == Some(key) || self.sight().contains(&key)
    }

    fn key_window(&self) -> bool {
        self.frame.is_key()
    }

    fn typing(&self, id: u32) -> bool {
        self.term(id).is_some_and(|open| open.face.has_keys())
    }
}
