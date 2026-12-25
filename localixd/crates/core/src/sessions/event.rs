//! What the sessions tell the other machines: the list, the pickers and the work hear of a
//! session's making, its turn, its title and its deletion here, and ask nothing.

use localixd_contracts::acp::Error;
use localixd_contracts::ids::{HarnessId, SessionId};
use localixd_contracts::meta::TurnStop;
use localixd_contracts::time::Now;

/// What an event carries, for who hears it.
pub(crate) use super::{Making, Shown};

/// What became of a prompt: told once of one the queue gave (`queue::Event::Go`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Prompted {
    /// Its agent has it.
    Taken,
    /// It was not taken.
    Refused {
        /// Why.
        error: Error,
        /// Whether its agent is known not to have it: false when the agent's process ended, or
        /// said the message, before it answered.
        sure: bool,
    },
    /// A person stopped the session before its agent was given it.
    Halted,
    /// Its device may not send it any more: it was given to nobody.
    NotAllowed,
}

/// What the sessions tell the other machines.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Event {
    /// A session was made in a harness and has the daemon's id; its `session/new` is answered
    /// once the list has it (`index::Event::Listed`). Raised again, with the same id, when a
    /// session with no turn yet moved to another harness (`moves.rs`).
    Created {
        /// The daemon's id.
        session: SessionId,
        /// Its harness.
        harness: HarnessId,
        /// The harness's own id of it.
        harness_session: String,
        /// The folder, as the client gave it.
        cwd: String,
        /// A client's `session/new`, or the same session raised again.
        making: Making,
    },
    /// The turn as a list shows it changed: an edge, never a repeat.
    Turned {
        /// The session.
        session: SessionId,
        /// Its turn now.
        shown: Shown,
        /// When, on the core's clock.
        at: Now,
    },
    /// A turn of the session ended.
    Ended {
        /// The session.
        session: SessionId,
        /// Why, when it is known.
        stop: Option<TurnStop>,
    },
    /// A client stopped the session's work (`session/cancel`, or a close that ends its turn).
    Stopped {
        /// The session.
        session: SessionId,
        /// Whether a turn of it ran, or was about to.
        running: bool,
    },
    /// What became of a prompt, of its queue or a client's own `session/prompt`.
    Prompted {
        /// The session.
        session: SessionId,
        /// The prompt's key; empty for one that had none and never reached the harness.
        key: String,
        /// What became of it.
        outcome: Prompted,
    },
    /// The harness gave a live session a title.
    Titled {
        /// The session.
        session: SessionId,
        /// The title.
        title: String,
    },
    /// A harness offers other models than it was last known to (`fresh.rs`): every client is told
    /// (`_ai.localix/harnesses/changed`), so a picker already drawn is asked for again.
    Offers(HarnessId),
    /// A session was deleted in its harness and forgotten.
    Deleted {
        /// The daemon's id.
        session: SessionId,
        /// Its harness.
        harness: HarnessId,
        /// The harness's own id of it.
        harness_session: String,
        /// Its folder.
        cwd: String,
    },
}
