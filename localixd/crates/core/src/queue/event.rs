//! What a session's queue tells the sessions, which alone reach its agent and its watchers.

use localixd_contracts::access::DeviceGrant;
use localixd_contracts::ext::queue::{PromptKey, Queue};
use localixd_contracts::ids::SessionId;
use serde_json::Value;

/// What the queues tell the other machines.
#[derive(Debug, Clone, PartialEq)]
pub enum Event {
    /// A prompt goes to its session's agent now. What became of it is told back
    /// (`sessions::Event::Prompted`), once.
    Go {
        /// The session.
        session: SessionId,
        /// The prompt's key.
        key: PromptKey,
        /// Its content blocks.
        prompt: Value,
        /// What the device that put it may do now; none when it is let in no more.
        grant: Option<DeviceGrant>,
    },
    /// The turn running, or the prompt on its way, is stopped for another of the queue.
    Stop(SessionId),
    /// A queue changed: the whole of it now.
    Changed {
        /// The session.
        session: SessionId,
        /// Its queue.
        queue: Queue,
    },
}
