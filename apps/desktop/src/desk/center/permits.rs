//! The permissions held in a terminal for a coding agent (desk/permits.rs), as the Event Center
//! shows them: one line each, in "The Agent Asks You", in the place of the program's own line
//! that it waits for approval. A line is titled by its terminal, as every terminal's line is,
//! with what the person approves beside it, and its buttons are the person's answer: Allow,
//! Always (only where the agent offered a rule), Deny, and Show, which leads to the terminal
//! where the agent's own dialog is open. Each line is known by its permission's number, so a
//! click answers the one the person saw, never one that took its place.

use super::{Do, Event, Kind, Leads};
use crate::desk::permits::{Choice, Waiting};

/// The line of permission `waiting`, in project `group`, on a terminal named `title`.
pub(super) fn line(waiting: &Waiting, group: &str, title: &str) -> Event {
    let key = &waiting.pane;
    let permit = |choice| Do::Permit {
        request: waiting.n,
        choice,
    };
    let id = format!("permit:{key}:{}", waiting.n);
    let mut event = Event::new(id, Kind::Ask, group, key)
        .says(title, waiting.words.clone())
        .names_its_tab()
        .button("Allow", permit(Choice::Allow));
    if waiting.always {
        event = event.button("Always", permit(Choice::Always));
    }
    event
        .button("Deny", permit(Choice::Deny))
        .button("Show", Do::Open(Leads::Tab(key.clone())))
}

#[cfg(test)]
#[path = "permits_tests.rs"]
mod tests;
