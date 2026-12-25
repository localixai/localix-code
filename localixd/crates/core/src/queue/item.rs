//! One prompt in a session's queue, as the daemon holds it and as a client is told it.

use localixd_contracts::access::DeviceGrant;
use localixd_contracts::ext::queue::{PromptKey, QueuedPrompt, QueuedState};
use localixd_contracts::ids::{DeviceId, SessionId};
use localixd_contracts::store::QueueRow;
use localixd_contracts::wire::{Count, Meta};
use serde_json::Value;

/// A prompt that waits, or is on its way.
#[derive(Debug, Clone, PartialEq)]
pub(super) struct Item {
    pub(super) key: PromptKey,
    /// Its place among the queue's others: the lowest goes first.
    pub(super) place: i64,
    pub(super) device: DeviceId,
    /// What its device may do now, kept as `access.toml` has it; none once it is let in no more.
    pub(super) grant: Option<DeviceGrant>,
    pub(super) at: u64,
    /// Its content blocks, whole.
    pub(super) prompt: Value,
    /// How many bytes they are as JSON (S6).
    pub(super) bytes: usize,
    /// The agent may have it already: it goes only when a person says so.
    pub(super) unsure: bool,
    /// Its blocks as a client is told them, and the bytes left out.
    light: Vec<Meta>,
    left: usize,
}

impl Item {
    pub(super) fn new(
        key: PromptKey,
        (device, grant): (DeviceId, Option<DeviceGrant>),
        at: u64,
        prompt: Value,
    ) -> Self {
        let mut light = prompt.clone();
        let left = crate::light::each_text(&mut light);
        Self {
            key,
            place: 0,
            device,
            grant,
            at,
            bytes: prompt.to_string().len(),
            prompt,
            unsure: false,
            light: blocks(light),
            left,
        }
    }

    /// One as the store kept it. Marked as on its way: whether it went is not known.
    pub(super) fn kept(row: QueueRow, grant: Option<DeviceGrant>) -> Self {
        Self {
            place: row.place,
            unsure: row.going,
            ..Self::new(row.key, (row.device, grant), row.at, row.prompt)
        }
    }

    /// The row the store keeps of it.
    pub(super) fn row(&self, session: &SessionId, going: bool) -> QueueRow {
        QueueRow {
            session: session.clone(),
            key: self.key.clone(),
            place: self.place,
            device: self.device.clone(),
            at: self.at,
            prompt: self.prompt.clone(),
            going,
        }
    }

    /// Where it stands while it waits.
    pub(super) const fn state(&self) -> QueuedState {
        if self.unsure {
            QueuedState::Unsure
        } else {
            QueuedState::Waiting
        }
    }

    /// Its content blocks whole, as a client gave them.
    pub(super) fn whole(&self) -> Vec<Meta> {
        blocks(self.prompt.clone())
    }

    /// As a client is told it.
    pub(super) fn told(&self, state: QueuedState) -> QueuedPrompt {
        let left = u64::try_from(self.left).unwrap_or(u64::MAX);
        QueuedPrompt {
            key: self.key.clone(),
            prompt: self.light.clone(),
            at: Count::capped(self.at),
            state: state.into(),
            left: (self.left > 0).then(|| Count::capped(left)),
        }
    }
}

/// The objects of an array of content blocks.
fn blocks(prompt: Value) -> Vec<Meta> {
    let Value::Array(blocks) = prompt else {
        return Vec::new();
    };
    let objects = blocks.into_iter().filter_map(|block| match block {
        Value::Object(block) => Some(block),
        Value::Null | Value::Bool(_) | Value::Number(_) | Value::String(_) | Value::Array(_) => {
            None
        }
    });
    objects.collect()
}
