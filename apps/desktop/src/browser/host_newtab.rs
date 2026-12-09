//! Adding work to the active session and reaching its chat pane.

use super::On;
use crate::browser::agents::AGENTS;
use crate::browser::choice::Entry;
use crate::browser::strip::{Click, Key};
use crate::browser::{Asked, Heard, icons, session};

impl On<'_> {
    /// The title bar's one Create menu adds a work session or content to the current one: a
    /// terminal, the board, its chat (reached when it has one, as Open Chat does), a tab of each kind
    /// a person opens (the Store), an agent's terminal.
    pub(super) fn add_work_content(&mut self, x: u32, y: u32) {
        let Some(open) = self.deck.as_ref() else {
            return;
        };
        let at = (f64::from(x), f64::from(y));
        // The coding agents under "Agents", each with its mark: the ones on the person's PATH to pick,
        // the rest shown greyed.
        let path = crate::browser::agents::path();
        let found: Vec<Option<&'static str>> =
            AGENTS.iter().map(|agent| agent.command_on(&path)).collect();
        // Each with its picture and the person's own keys for it, as the menu bar shows them.
        let keyed = |label: &str, kind: &str, id: &str| Entry::Item {
            label: label.into(),
            marked: false,
            off: false,
            icon: Some(icons::of_kind(kind)),
            key: crate::browser::shortcuts::keys_of(id),
            detail: None,
            here: false,
        };
        let agents = (AGENTS.iter().zip(&found))
            .map(|(agent, command)| match command {
                Some(_) => item(agent.name.to_string(), false, Some(agent.mark)),
                None => item(
                    format!("{} \u{2014} not installed", agent.name),
                    true,
                    Some(agent.mark),
                ),
            })
            .collect();
        let companion = crate::kind::companion();
        let mut entries = vec![
            keyed("New Work Session", "term", "new-work-session"),
            Entry::Line { line: true },
            keyed("New Terminal", "term", "new-terminal"),
            keyed("Board", "board", "board"),
        ];
        entries.extend(companion.map(|chat| keyed(chat.title, chat.id, chat.id)));
        let kinds = crate::kind::opened_from_create();
        entries.extend(
            kinds
                .iter()
                .map(|about| keyed(about.title, about.id, about.command())),
        );
        entries.extend([
            Entry::Line { line: true },
            Entry::Sub {
                label: "Agent Terminals".into(),
                items: agents,
                marked: false,
            },
        ]);
        // The kinds follow the chat's line, when there is one, and the agents follow the kinds.
        let first_kind = 3 + usize::from(companion.is_some());
        let first_agent = first_kind + kinds.len();
        let asked = match open.pick(at, &entries) {
            Some(0) => Asked::WorkSession,
            Some(1) => Asked::Terminal(None),
            Some(2) => Asked::Board,
            Some(at) if at < first_kind => return self.open_chat(),
            Some(at) if at < first_agent => match kinds.get(at - first_kind) {
                Some(about) => Asked::Kind(about.id),
                None => return,
            },
            Some(at) => match found.get(at - first_agent).copied().flatten() {
                Some(command) => Asked::WorkAgent(command),
                None => return,
            },
            None => return,
        };
        self.ask(asked);
    }

    /// Enter the conversation already in this session, or start its first chat pane.
    pub(super) fn open_chat(&mut self) {
        let Some(companion) = crate::kind::companion() else {
            return;
        };
        if !self.enter(session::chat) {
            self.ask(Asked::Kind(companion.id));
        }
    }

    /// The chat of this session in front with its screen `screen` shown (the bar's localixd:
    /// the chat's localixd panel, the one place localixd is managed from), a new chat where
    /// the session has none.
    pub(super) fn chat_screen(&mut self, screen: &'static str) {
        if crate::kind::companion().is_none() {
            return;
        }
        let chat = self.entered(session::chat).map(Key::name);
        self.ask(Asked::ChatScreen { screen, chat });
    }

    /// The session's terminal in front with the keys (⌃`), or a new one where it has none.
    pub(super) fn show_terminal(&mut self) {
        let terminal = |key: Key| matches!(key, Key(_)) && !session::chat(key);
        if !self.enter(terminal) {
            self.ask(Asked::Terminal(None));
        }
    }

    /// The pane of the session shown that is `wanted` (the one shown first) in front with the
    /// keys, the session unzoomed to show it; whether there was one.
    fn enter(&mut self, wanted: impl Fn(Key) -> bool) -> bool {
        self.deck.is_none() || self.entered(wanted).is_some()
    }

    /// The pane `enter` brought to the front: its key, none when the session has no such pane.
    fn entered(&mut self, wanted: impl Fn(Key) -> bool) -> Option<Key> {
        let open = self.deck.as_ref()?;
        let found = open.shown_key().and_then(|key| {
            if wanted(key) {
                return Some(key);
            }
            open.tab_holding(&key.name())?
                .tree
                .visible()
                .iter()
                .filter_map(|key| Key::parse(key))
                .find(|key| wanted(*key))
        })?;
        if open.shown_key() != Some(found) && open.zoomed() == Some(true) {
            self.zoom();
        }
        if super::act(self.deck, Click::Show(found), self.shared).is_ok()
            && let Some(open) = self.deck.as_ref()
        {
            open.focus_shown();
        }
        Some(found)
    }

    /// An agent's mark where no tab is left: a terminal of the project shown that runs it, when
    /// it is installed.
    pub(super) fn start_agent(&self, id: &str) {
        let path = crate::browser::agents::path();
        let agent = AGENTS.iter().find(|agent| agent.id == id);
        if let Some(command) = agent.and_then(|agent| agent.command_on(&path)) {
            self.ask(Asked::Agent(command));
        }
    }

    /// The person asks for a new tab of the project shown.
    fn ask(&self, asked: Asked) {
        let Some(open) = self.deck.as_ref() else {
            return;
        };
        let group = open.shown_project(self.shared);
        self.shared.heard(&group, Heard::Asked(asked));
    }
}

fn item(label: String, off: bool, icon: Option<&'static str>) -> Entry {
    Entry::Item {
        label,
        marked: false,
        off,
        icon,
        key: None,
        detail: None,
        here: false,
    }
}
