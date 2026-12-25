//! A session's queue: the prompts a person sent while a turn ran, which the daemon keeps and puts
//! to the agent one at a time as each turn ends, whether or not a client is there. A client shows
//! what it is told, always the whole queue, and asks for changes by a prompt's key.

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::ids::SessionId;
use crate::wire::{Count, Meta, Open, SafeInt, Variant, chars_within, present, text};

/// The most prompts one session's queue holds.
pub const QUEUE_MAX: usize = 32;

/// The most bytes the prompts of one session's queue hold together, as JSON.
pub const QUEUE_BYTES: usize = 32 * 1024 * 1024;

text!(
    /// A prompt's key: what a client names it by, made once for each prompt and never used again.
    /// It is the prompt's `idempotencyKey` as the agent gets it and as `ai.localix/prompt` says it.
    PromptKey,
    "a prompt's key (1 to 200 characters)",
    |text| chars_within(text, 1, 200).then_some(text)
);

/// Where a prompt put in a queue stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum QueuedState {
    /// It waits for its turn.
    Waiting,
    /// It is on its way to the agent, which has not taken it yet: it can be taken back no more.
    Sending,
    /// The daemon stopped, or the agent's process ended, while it was on its way: the agent may
    /// have it. It goes again only when a person says so.
    Unsure,
    /// The agent took it: it is no longer in the queue.
    Sent,
    /// It was taken out before it went.
    Removed,
}

impl Variant for QueuedState {}

/// Why a queue stands though no turn runs.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum QueueHeldReason {
    /// A person stopped the turn before it.
    Cancelled,
    /// The turn before it failed, or the agent did not take its first prompt.
    Error,
    /// The daemon was started again.
    Restarted,
}

impl Variant for QueueHeldReason {}

/// Why the agent did not take a prompt, as it or the daemon said: a JSON-RPC error.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct QueueError {
    /// Its code.
    pub code: SafeInt,
    /// Its message.
    pub message: String,
    /// Its data, if any.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<Value>,
}

/// A queue that stands until a person says it goes on.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct QueueHeld {
    /// Why.
    pub reason: Open<QueueHeldReason>,
    /// Why the first prompt was not taken; absent when a turn failed, which the session says.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<QueueError>,
}

/// One prompt of a queue, light: a long text is its beginning, a picture has no data.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct QueuedPrompt {
    /// Its key.
    pub key: PromptKey,
    /// Its ACP content blocks, without their heavy parts.
    pub prompt: Vec<Meta>,
    /// When it was put, in milliseconds since the Unix epoch.
    pub at: Count,
    /// Where it stands: `waiting`, `sending` or `unsure`.
    pub state: Open<QueuedState>,
    /// How many bytes of it were left out; absent when it is whole.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub left: Option<Count>,
}

/// A session's queue, whole.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct Queue {
    /// Its prompts, the next to go first.
    pub prompts: Vec<QueuedPrompt>,
    /// A number that grows each time a person stops the session or something else makes the queue
    /// stand, and never comes back: what `queue/now` and `queue/resume` made again name.
    pub stands: Count,
    /// Why it stands; absent when its next prompt goes by itself.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub held: Option<QueueHeld>,
}

/// `_ai.localix/queue/put`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self", rename_all = "camelCase")]
pub struct QueuePutParams {
    /// The session.
    pub session_id: SessionId,
    /// The prompt's key, a new one for each prompt.
    pub key: PromptKey,
    /// Its ACP content blocks, as `session/prompt` takes them; at least one.
    pub prompt: Vec<Meta>,
    /// Prompts it takes the place of, all of them or none.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub instead: Option<Vec<PromptKey>>,
    /// The person goes on with a session that was stopped: a queue that stands, or will once the
    /// turn stopped has ended, goes on, this prompt first. No turn is stopped for it.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resume: Option<bool>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/queue/put`'s result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct QueuePutResult {
    /// Where the prompt of that key stands now; `sent` and `removed` for a key put before.
    pub state: Open<QueuedState>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// The params of `_ai.localix/queue/get` and `queue/remove`: one prompt.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self", rename_all = "camelCase")]
pub struct QueueKeyParams {
    /// The session.
    pub session_id: SessionId,
    /// The prompt's key.
    pub key: PromptKey,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/queue/now`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self", rename_all = "camelCase")]
pub struct QueueNowParams {
    /// The session.
    pub session_id: SessionId,
    /// The prompt's key.
    pub key: PromptKey,
    /// The queue's `stands` when the person said it, named by a call made again since its answer
    /// was lost: once something made the queue stand since, the call lets nothing go.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stands: Option<Count>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/queue/get`'s result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct QueueGetResult {
    /// Its content blocks, whole; absent when it is not in the queue.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub prompt: Option<Vec<Meta>>,
    /// Where it stands; absent when the daemon knows no prompt of that key.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub state: Option<Open<QueuedState>>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/queue/remove`'s result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct QueueRemoveResult {
    /// Whether this call took it out: it was in the queue, and will not be sent.
    pub removed: bool,
    /// Where it stands after the call; absent when the daemon knows no prompt of that key.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub state: Option<Open<QueuedState>>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/queue/now`'s result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct QueueNowResult {
    /// Where it stands after the call; absent when the daemon knows no prompt of that key.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub state: Option<Open<QueuedState>>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/queue/resume`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self", rename_all = "camelCase")]
pub struct QueueResumeParams {
    /// The session.
    pub session_id: SessionId,
    /// The queue's `stands` when the person said it, as `queue/now` has it.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stands: Option<Count>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/queue/changed`: a session's queue after a change, whole.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self", rename_all = "camelCase")]
pub struct QueueChanged {
    /// The session.
    pub session_id: SessionId,
    /// Its queue now.
    pub queue: Queue,
}

crate::wire::objects!(
    QueueError,
    QueueHeld,
    QueuedPrompt,
    Queue,
    QueuePutParams,
    QueuePutResult,
    QueueKeyParams,
    QueueNowParams,
    QueueGetResult,
    QueueRemoveResult,
    QueueNowResult,
    QueueResumeParams,
    QueueChanged,
);
