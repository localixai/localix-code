//! A task deleted (`_ai.localix/work/delete`): gone from the store with its links, by a person's
//! word at the revision they read, never by the daemon. What a client is given of it is only what
//! it needs to forget it ([`WorkGone`]): its id, its project and the revision it went at. The
//! change is numbered like any other, so `work/since` gives it to a client that was away
//! (`deleted`), and `work/deleted` tells the clients that are there.

use serde::{Deserialize, Serialize};

use super::{OperationId, Revision, WorkActor};
use crate::ext::paths::Root;
use crate::ids::{ProjectId, WorkId};
use crate::stream::Cursor;
use crate::wire::{Meta, present};

/// `_ai.localix/work/delete`'s params: the task as read at `revision`, deleted.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[serde(rename_all = "camelCase")]
pub struct WorkDeleteParams {
    /// The client's name for this change.
    pub operation_id: OperationId,
    /// The task.
    pub work_id: WorkId,
    /// The revision the caller read.
    pub revision: Revision,
    /// Who deletes it; absent, a person. A worker deletes only its own task or one nobody holds.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub actor: Option<WorkActor>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// A task that is gone: what a client needs to forget it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[serde(rename_all = "camelCase")]
pub struct WorkGone {
    /// The task.
    pub work_id: WorkId,
    /// Its project.
    pub project_id: ProjectId,
    /// Its project's root.
    pub root: Root,
    /// The revision it went at: one past its last.
    pub revision: Revision,
}

/// `_ai.localix/work/delete`'s result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct WorkDeleteResult {
    /// The task deleted.
    pub deleted: WorkGone,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/work/deleted`: a task deleted, told to every client whose device may read its
/// project.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct WorkDeleted {
    /// The task deleted.
    pub deleted: WorkGone,
    /// The work's changes once this one is counted.
    pub cursor: Cursor,
}

/// The most tasks one `work/since` gives as deleted: no more changes are kept.
const GONE_MOST: usize = 1_000;

/// `deleted` when present: 1 to [`GONE_MOST`] tasks.
pub(super) fn some<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<Vec<WorkGone>>, D::Error> {
    let gone = Vec::<WorkGone>::deserialize(deserializer)?;
    if (1..=GONE_MOST).contains(&gone.len()) {
        Ok(Some(gone))
    } else {
        Err(serde::de::Error::custom("1 to 1000 tasks"))
    }
}

crate::wire::objects!(WorkDeleteParams, WorkGone, WorkDeleteResult, WorkDeleted);
