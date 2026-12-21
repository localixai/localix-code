//! `ai.localix/times`: when a session the daemon lists was made, and when the person last wrote in
//! it, the list's order (LXD-051). The entry's `updatedAt` is when its last message came, the time
//! a client shows; `promptedAt` moves only when the person writes, so a client that orders by it
//! never moves a row on an answer, a turn's end or a title.

use serde::{Deserialize, Serialize};

use crate::time::Timestamp;
use crate::wire::present;

/// A listed session's moments.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimesMeta {
    /// When it was made; none for one made before the daemon kept it.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub created_at: Option<Timestamp>,
    /// When the person last wrote in it, else when it was made: the list's order.
    pub prompted_at: Timestamp,
}
