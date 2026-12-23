//! What the sessions tell the other machines: the list, the pickers and the work hear of a
//! session's making, its turn, its title and its deletion here, and ask nothing.

use localixd_contracts::ids::{HarnessId, SessionId};
use localixd_contracts::time::Now;

/// What an event carries, for who hears it.
pub(crate) use super::{Making, Shown};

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
