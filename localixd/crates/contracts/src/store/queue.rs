//! What the store keeps of the sessions' queues (`_ai.localix/queue/*`, D5): each prompt that
//! waits, until it is sent or taken out, and for a day the keys of those that left, so a call made
//! again after a lost answer never puts one twice.

use serde_json::Value;

use crate::ext::queue::PromptKey;
use crate::ids::{DeviceId, SessionId};

/// One prompt waiting in a session's queue.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct QueueRow {
    /// The session.
    pub session: SessionId,
    /// The prompt's key, one of a kind in the session.
    pub key: PromptKey,
    /// Its place among the session's others: the lowest goes first.
    pub place: i64,
    /// The device that put it.
    pub device: DeviceId,
    /// When, in milliseconds since the Unix epoch.
    pub at: u64,
    /// Its ACP content blocks.
    pub prompt: Value,
    /// Whether it was marked as on its way to the agent: written before it is handed over, so a
    /// daemon that stops in between knows it may have gone.
    pub going: bool,
}

/// A key whose prompt left its queue.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SpentKey {
    /// The session.
    pub session: SessionId,
    /// The key.
    pub key: PromptKey,
    /// Whether the agent took it; else it was taken out.
    pub sent: bool,
    /// Until when it is kept, in milliseconds since the Unix epoch.
    pub kept_until: u64,
}

/// Every queue as the store kept it, read once at boot.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct QueueKept {
    /// The prompts, by session and place.
    pub rows: Vec<QueueRow>,
    /// The keys spent, the first to be forgotten first.
    pub spent: Vec<SpentKey>,
}

/// One change of one session's queue, kept whole or not at all.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct QueueWrite {
    /// The session.
    pub session: SessionId,
    /// The keys whose prompts leave, each with whether the agent took it.
    pub gone: Vec<(PromptKey, bool)>,
    /// A prompt put.
    pub put: Option<QueueRow>,
    /// Prompts already there: each one's place, and whether it is on its way.
    pub moved: Vec<(PromptKey, i64, bool)>,
    /// Now, in milliseconds since the Unix epoch: keys kept until before it are forgotten.
    pub now: u64,
    /// Until when the keys that leave are kept.
    pub kept_until: u64,
}
