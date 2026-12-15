//! `ai.localix/origin`: where a session the daemon lists came from, so a client can tell the
//! sessions people started through it from those the agents had of their own (started in a
//! terminal, another editor, another tool). The store keeps it with the session's id from the
//! moment the daemon first gives one (D5), and a later sight of the session never rewrites it:
//! a session found in its harness's list and resumed here stays found.

use serde::{Deserialize, Serialize};

use crate::wire::{Open, Variant};

/// Where a session came from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SessionOrigin {
    /// A client made it through this daemon (`session/new`).
    Made,
    /// The daemon found it in its harness's own list: started elsewhere.
    Found,
    /// The daemon knew it before it kept where sessions came from.
    Unknown,
}

impl Variant for SessionOrigin {}

/// `ai.localix/origin` on each `session/list` entry and the session of
/// `_ai.localix/sessions/changed`: a [`SessionOrigin`], open, so a client reads a value it does
/// not know as `unknown`.
pub type OriginMeta = Open<SessionOrigin>;
