//! The shell's steps as the daemon tells them from its marks (OSC 133, `step`): its prompt ready,
//! a command started, that command ended and how. Kept here to count and time them, for the waits on
//! them and for telling the person of a command of theirs that ended; never acted on.

use std::time::{Duration, Instant};

use super::super::daemon::Step;

/// How a command ended: its exit code when the shell said one, and how long it ran.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Ended {
    pub code: Option<i32>,
    pub took: Duration,
}

/// What the steps told so far.
#[derive(Debug, Default)]
pub(super) struct Shell {
    prompts: u64,
    /// The command at work: since when, and whether the person's own keys typed it.
    running: Option<(Instant, bool)>,
    ended: u64,
    /// The last command that ended, and whether it was the person's.
    last: Option<(Ended, bool)>,
    /// Something was typed since the last prompt, and some of it by the person.
    typed: bool,
    person: bool,
}

impl Shell {
    /// One step told. An end with no start (Enter alone at a prompt) ends nothing, and a start
    /// told twice is one command.
    pub(super) fn step(&mut self, step: Step) {
        match step {
            Step::Prompt => {
                self.prompts += 1;
                self.typed = false;
                self.person = false;
            }
            Step::Started => {
                let person = self.person;
                self.running.get_or_insert_with(|| (Instant::now(), person));
            }
            Step::Ended(code) => {
                if let Some((since, theirs)) = self.running.take() {
                    let took = since.elapsed();
                    self.last = Some((Ended { code, took }, theirs));
                    self.ended += 1;
                }
            }
        }
    }

    /// How many prompts the shell said it shows.
    pub(super) fn prompts(&self) -> u64 {
        self.prompts
    }

    /// Something was typed at the prompt; `person`: by the person's own keys.
    pub(super) fn typed_in(&mut self, person: bool) {
        self.typed = true;
        self.person |= person;
    }

    pub(super) fn typed_since_prompt(&self) -> bool {
        self.typed
    }

    /// Since when a command is at work, while one is.
    pub(super) fn running(&self) -> Option<Instant> {
        self.running.map(|(since, _)| since)
    }

    /// How many commands ended, and how the last did.
    pub(super) fn ended(&self) -> (u64, Option<Ended>) {
        (self.ended, self.last.map(|(ended, _)| ended))
    }

    /// Whether the last command that ended was typed by the person.
    pub(super) fn theirs(&self) -> bool {
        self.last.is_some_and(|(_, theirs)| theirs)
    }
}

#[cfg(test)]
#[path = "shell_tests.rs"]
mod tests;
