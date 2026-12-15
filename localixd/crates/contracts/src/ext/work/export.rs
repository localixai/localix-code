//! A project's work, or one task, given whole for a client to save (`_ai.localix/work/export`):
//! each task as `work/get` answers it, archived ones too, with its chat's id and its links as the
//! device may see them; never a file's content, a chat's history, a terminal's output or a
//! secret. The client writes the file; the daemon writes nothing. A large project comes in pages
//! in the order the tasks were made, every page of one export read at one state of the work: a
//! change to the project or to the grants after the first page answers the next with `reset`,
//! and the client starts the export again.

use serde::{Deserialize, Serialize};

use super::WorkEntry;
use crate::ext::paths::Root;
use crate::ids::{ProjectId, WorkId};
use crate::wire::{Meta, True, Whole, present};

/// The export's format, raised with any change a reader of a saved export must follow.
pub const WORK_EXPORT_FORMAT: u64 = 1;

/// An export's format number.
pub type ExportFormat = Whole<1, 4_294_967_295>;

/// `_ai.localix/work/export`'s params: a project by its id or a folder in it, or one task.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[serde(rename_all = "camelCase")]
pub struct WorkExportParams {
    /// The project; or `root`; or `workId` alone.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_id: Option<ProjectId>,
    /// A folder whose project to export; or `projectId`; or `workId` alone.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub root: Option<Root>,
    /// One task alone; not with `projectId` or `root`.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub work_id: Option<WorkId>,
    /// The page after the one that answered it as `nextPage`.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub page: Option<String>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/work/export`'s result: one page of the export.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[serde(rename_all = "camelCase")]
pub struct WorkExportResult {
    /// The export's format, [`WORK_EXPORT_FORMAT`].
    pub format: ExportFormat,
    /// The project.
    pub project_id: ProjectId,
    /// Its root.
    pub root: Root,
    /// The tasks of this page, in the order they were made.
    pub work: Vec<WorkEntry>,
    /// The next page's mark while more follow.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub next_page: Option<String>,
    /// The work changed since the export's first page: nothing is given; export again.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reset: Option<True>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

crate::wire::objects!(WorkExportParams, WorkExportResult);
