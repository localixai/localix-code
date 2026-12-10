//! What a session tells whoever listens besides its screen, and what the person has seen of it:
//! that its program has another note for them, and that its shell ended a command (with whether
//! their own keys typed it); the command of theirs that ended while they were not looking, kept
//! until they type in the terminal, and whether its program rang the bell while they were not
//! looking, kept as long. The daemon tells what happened; what was seen is this viewer's.

use std::sync::Arc;

use super::{Ended, Session, Shared};

/// Hears each command the shell ended, and whether the person typed it.
type Commanded = dyn Fn(Ended, bool) + Send + Sync;

/// The most characters of a note kept: the words are a program's.
const NOTE_MOST: usize = 200;

#[derive(Default)]
pub(super) struct Told {
    /// Called when what waits for the person in the terminal comes or goes (the program's note,
    /// a command of theirs that ended unseen).
    pub(super) on_note: Option<Arc<dyn Fn() + Send + Sync>>,
    /// The program's last note, while the person has not typed since, and how many came.
    pub(super) note: Option<String>,
    notes: u32,
    on_command: Option<Arc<Commanded>>,
    /// How many commands the shell had ended when `on_command` was last called.
    commands: u64,
    /// The last command of the person's that ended unseen, by its number; a newer one replaces it.
    pub(super) unseen: Option<(u32, Ended)>,
    numbered: u32,
    /// The program rang the bell unseen, by the number it was given; a bell rung again before
    /// the person looked keeps it.
    pub(super) rang: Option<u32>,
}

impl Session {
    /// What the program asked to tell the person, with its number, until they type in the
    /// terminal: plain words of the program's, for the person and no agent.
    pub fn note(&self) -> Option<(u32, String)> {
        let state = self.shared.lock();
        Some((state.told.notes, state.told.note.clone()?))
    }

    /// `heard` each time the note comes or goes, or a command of the person's that ended unseen
    /// is seen.
    pub fn on_note(&self, heard: impl Fn() + Send + Sync + 'static) {
        self.shared.lock().told.on_note = Some(Arc::new(heard));
    }

    /// `heard` with each command the shell says it ended from here on (once, however often its
    /// end is said), and whether the person's own keys typed it: an agent's `type_in` does not.
    pub fn on_command(&self, heard: impl Fn(Ended, bool) + Send + Sync + 'static) {
        let mut state = self.shared.lock();
        state.told.commands = state.shell.ended().0;
        state.told.on_command = Some(Arc::new(heard));
    }

    /// A command of the person's ended while they were not looking (the window decides): it waits
    /// for them, numbered, until they type in the terminal.
    pub fn unseen(&self, ended: Ended) {
        let mut state = self.shared.lock();
        let told = &mut state.told;
        told.numbered = told.numbered.wrapping_add(1);
        told.unseen = Some((told.numbered, ended));
    }

    /// The program rang the bell while the person was not looking (the window decides): it waits
    /// for them, numbered, until they type in the terminal; rung again meanwhile, it is the same.
    pub fn rang_unseen(&self) {
        let mut state = self.shared.lock();
        let told = &mut state.told;
        if told.rang.is_none() {
            told.numbered = told.numbered.wrapping_add(1);
            told.rang = Some(told.numbered);
        }
    }

    /// The number of the bell rung unseen that waits for the person, if one does.
    pub fn unseen_bell(&self) -> Option<u32> {
        self.shared.lock().told.rang
    }

    /// The command of the person's that ended unseen and waits for them, with its number.
    pub fn unseen_command(&self) -> Option<(u32, Ended)> {
        self.shared.lock().told.unseen
    }
}

/// The program asked to tell the person something, `title` over `body`: its words kept as one
/// plain line, and whoever listens told.
pub(super) fn noticed(shared: &Shared, title: Option<&str>, body: &str) {
    let words = match (plain(title.unwrap_or_default()), plain(body)) {
        (title, body) if title.is_empty() => body,
        (title, body) if body.is_empty() => title,
        (title, body) => format!("{title}: {body}"),
    };
    if words.is_empty() {
        return;
    }
    let heard = {
        let mut state = shared.lock();
        state.told.note = Some(words.chars().take(NOTE_MOST).collect());
        state.told.notes = state.told.notes.wrapping_add(1);
        state.told.on_note.clone()
    };
    if let Some(heard) = heard {
        heard();
    }
}

/// Words of a program's as one line: no control character, no run of spaces.
fn plain(words: &str) -> String {
    let words: String = (words.chars())
        .map(|ch| if ch.is_control() { ' ' } else { ch })
        .collect();
    words.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Whoever listens told that the shell ended a command since it was last told: the last of them,
/// once.
pub(super) fn commanded(shared: &Shared) {
    let heard = {
        let mut state = shared.lock();
        let (count, ended) = state.shell.ended();
        if count == state.told.commands {
            return;
        }
        state.told.commands = count;
        let theirs = state.shell.theirs();
        (state.told.on_command.clone()).zip(ended.map(|ended| (ended, theirs)))
    };
    if let Some((heard, (ended, theirs))) = heard {
        heard(ended, theirs);
    }
}

#[cfg(test)]
#[path = "told_tests.rs"]
mod tests;
