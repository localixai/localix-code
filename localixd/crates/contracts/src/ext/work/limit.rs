//! A project's own settings of the board (`_ai.localix/work/limit`): how many tasks one worker,
//! or the agent, holds in `doing`. Set by a person's client once per operation like any change of
//! the work, numbered with the work's changes, told to every client that may read the project as
//! `_ai.localix/work/projectChanged`, and given by `work/since` to a client that was away.

use serde::{Deserialize, Serialize};

use super::OperationId;
use super::board::DoingLimit;
use crate::ext::paths::Root;
use crate::ids::ProjectId;
use crate::stream::Cursor;
use crate::wire::{Meta, present};

/// A project as the board reads it: its id, its root and its limit.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[serde(rename_all = "camelCase")]
pub struct WorkProject {
    /// The project.
    pub project_id: ProjectId,
    /// Its root, by its real path.
    pub root: Root,
    /// The most tasks one worker, or the agent, holds in `doing`.
    pub doing_limit: DoingLimit,
}

/// `_ai.localix/work/limit`'s params: a project, by its id or a folder of it, and its limit.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[serde(rename_all = "camelCase")]
pub struct WorkLimitParams {
    /// The client's name for this change.
    pub operation_id: OperationId,
    /// The project, by its id; exactly one of this and `root`.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_id: Option<ProjectId>,
    /// The project, by any folder of it.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub root: Option<Root>,
    /// The most tasks one worker, or the agent, holds in `doing`: 1 to 9.
    pub doing: DoingLimit,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/work/limit`'s result: the project after the call.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct WorkLimitResult {
    /// The project.
    pub project: WorkProject,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/work/projectChanged`: a project's limit changed, told to every client whose
/// device may read it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct WorkProjectChanged {
    /// The project after the change.
    pub project: WorkProject,
    /// The work's changes once this one is counted.
    pub cursor: Cursor,
}

/// The most projects one `work/since` gives: no more changes are kept.
const PROJECTS_MOST: usize = 1_000;

/// `projects` when present: 1 to [`PROJECTS_MOST`].
pub(super) fn some<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<Vec<WorkProject>>, D::Error> {
    let projects = Vec::<WorkProject>::deserialize(deserializer)?;
    if (1..=PROJECTS_MOST).contains(&projects.len()) {
        Ok(Some(projects))
    } else {
        Err(serde::de::Error::custom("1 to 1000 projects"))
    }
}

crate::wire::objects!(
    WorkProject,
    WorkLimitParams,
    WorkLimitResult,
    WorkProjectChanged
);
