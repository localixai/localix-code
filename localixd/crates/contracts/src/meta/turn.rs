//! `ai.localix/turn`: where a session's turn stands, and how the daemon knows it. A turn the
//! daemon runs is known from its harness's own word (ACP v2's `state_update`) or the daemon's own
//! (a turn it failed); a session run outside the daemon only from what its files show. So each
//! state says its `source` and whether it is `authoritative` or `inferred`: silence is never taken
//! for an ended turn, nor a lost connection, nor a turn waiting on a permission. A turn has an id
//! of the run, never used again, and when it ends, why (`stopReason`); `sessions/since` gives
//! every turn ended after a cursor (`ended`), not only the last state, so a client that was away
//! learns of each.

use serde::{Deserialize, Serialize};

use crate::ids::{SessionId, TurnId};
use crate::time::Timestamp;
use crate::wire::{Open, Variant, present};

/// A session's turn as a list shows it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TurnState {
    /// No turn runs.
    Idle,
    /// A turn runs.
    Running,
    /// A turn runs and waits on the person: a permission, a question.
    Waiting,
    /// Where it stands cannot be seen now (the harness said it lost sight of its work, or what
    /// was seen of the session broke off); the last state known is no longer current.
    Unknown,
}

impl Variant for TurnState {}

/// Who says where a turn stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TurnSource {
    /// The daemon itself (a turn it ended because its harness could not go on).
    Daemon,
    /// The harness, in its own report of the session's state.
    Harness,
    /// What the daemon saw of a session run outside it, in its files.
    Observation,
}

impl Variant for TurnSource {}

/// How sure that is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TurnConfidence {
    /// Said by the party that runs the turn.
    Authoritative,
    /// Read from what it left behind: a turn seen ended may not mean the session is free.
    Inferred,
}

impl Variant for TurnConfidence {}

/// What a waiting turn waits for.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum WaitingFor {
    /// A permission asked of the person.
    Permission,
    /// A question or a form.
    Input,
    /// Something else the harness says it waits on.
    Other,
}

impl Variant for WaitingFor {}

/// Why a turn ended (ACP's stop reasons, and `error` for a failure).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TurnStop {
    /// The agent finished its answer.
    EndTurn,
    /// The model's token limit.
    MaxTokens,
    /// The most requests a turn may make.
    MaxTurnRequests,
    /// The agent refused to go on.
    Refusal,
    /// Cancelled (`session/cancel`, or interrupted).
    Cancelled,
    /// It failed.
    Error,
}

impl Variant for TurnStop {}

/// `ai.localix/turn`: the turn's state and since when, and how that is known.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[serde(rename_all = "camelCase")]
pub struct TurnMeta {
    /// The state.
    pub state: Open<TurnState>,
    /// Since when.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub since: Option<Timestamp>,
    /// The turn running, waiting, or last ended; absent before the first turn known.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub turn_id: Option<TurnId>,
    /// Who says it; absent from a daemon before this field.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source: Option<Open<TurnSource>>,
    /// How sure it is.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub confidence: Option<Open<TurnConfidence>>,
    /// What a `waiting` turn waits for.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub waiting_for: Option<Open<WaitingFor>>,
    /// Why an `idle` session's last turn ended, when known.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stop_reason: Option<Open<TurnStop>>,
}

/// A turn that ended, as `sessions/since` gives each one after a cursor.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[serde(rename_all = "camelCase")]
pub struct TurnEnded {
    /// The session.
    pub session_id: SessionId,
    /// The turn.
    pub turn_id: TurnId,
    /// When it ended.
    pub at: Timestamp,
    /// Why, when known.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stop_reason: Option<Open<TurnStop>>,
    /// Who says it ended.
    pub source: Open<TurnSource>,
    /// How sure that is.
    pub confidence: Open<TurnConfidence>,
}

crate::wire::objects!(TurnMeta, TurnEnded);
