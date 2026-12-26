//! `ai.localix/kind`: what a session is for (LXD-062). A person's chat, or an application's own
//! question to an agent (a text put right, a commit's message), which is no chat of anybody's:
//! listed to nobody, told to nobody, and gone with the connection that made it. Where a session
//! came from is another thing and has its own key (`ai.localix/origin`).

use serde::{Deserialize, Serialize};

use crate::wire::{Open, Variant};

/// What a session is for. A client names it on `session/new`; one named nothing is a chat.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SessionKind {
    /// A person's conversation with an agent.
    #[default]
    Chat,
    /// An application's own: known to the connection that made it alone, and ended with it.
    System,
}

impl Variant for SessionKind {}

/// `ai.localix/kind` on the answer of a `session/new` that asked for another kind than a chat: the
/// kind the session is of. A daemon from before kinds answers none, and made a chat.
pub type KindMeta = Open<SessionKind>;
