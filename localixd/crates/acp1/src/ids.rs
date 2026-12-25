//! Ids the translator makes itself (a message, a plan, a tool call a v1 party needs and the
//! other side did not give): a counter per translator, no clock and no randomness (P1), under a
//! prefix no agent uses, so one run's ids repeat exactly. A session outlives its harness's process,
//! so the translator of the next process goes on from the last one's counter: two messages of a
//! session never share an id.

/// The prefix of every id the translator makes.
pub(crate) const PREFIX: &str = "lxd1-";

/// What an id names, as its letter after the prefix.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Made {
    /// An agent message or thought made of v1 chunks with no `messageId`.
    Message,
    /// A user message: a prompt a v1 harness took.
    User,
    /// A session's one plan, from v1's legacy `plan`.
    Plan,
    /// A tool call a v1 permission request needs and the v2 one did not name.
    ToolCall,
}

/// The counter of one translator, at the last id it made.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord)]
pub struct Ids {
    next: u64,
}

impl Ids {
    /// A new id of `kind`: `lxd1-<letter><n>`.
    pub(crate) fn make(&mut self, kind: Made) -> String {
        self.next = self.next.wrapping_add(1);
        let letter = match kind {
            Made::Message => 'm',
            Made::User => 'u',
            Made::Plan => 'p',
            Made::ToolCall => 't',
        };
        format!("{PREFIX}{letter}{}", self.next)
    }
}
