//! `ai.localix/kind`: what a session is for (LXD-062). A person's chat, or an application's own,
//! which is no chat of anybody's and is listed to nobody: a question (a text put right, a commit's
//! message), gone with the connection that made it, or a dialog that the application goes on with
//! the next time it runs. Where a session came from is another thing and has its own key
//! (`ai.localix/origin`).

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
    /// An application's own too, and kept: any program of this machine that knows its id opens it
    /// again, until it is deleted.
    Aside,
}

impl Variant for SessionKind {}

/// `ai.localix/kind` on the answer of a `session/new` that asked for another kind than a chat: the
/// kind the session is of. A daemon from before kinds answers none, and made a chat.
pub type KindMeta = Open<SessionKind>;
