//! The person's work: tasks the daemon keeps for every client of the machine (D5), so a task
//! started in one client is the same task in another, whether or not it has a chat, and stays
//! when the window, the tab or the agent that began it is gone. A task belongs to a project, named
//! by a [`ProjectId`] the daemon keeps apart from the recent list, so leaving the recent list
//! never loses work.
//!
//! Every change names the revision it was read at and an [`OperationId`] the client chose: a
//! stale revision is refused with [`WORK_CONFLICT`] and the task as it is now; the same operation
//! sent again with the same body is answered as the first time, never done twice; with another
//! body it is refused. What a device sees and changes is decided by its grant on the project's
//! root (S1): `sessions.read` to read, `sessions.start` to create, `sessions.configure` to change.

mod board;
mod export;
mod gone;
mod limit;
mod resource;

use serde::{Deserialize, Serialize};

use crate::ext::paths::Root;
use crate::ids::{ProjectId, SessionId, WorkId};
use crate::stream::Cursor;
use crate::time::Timestamp;
use crate::wire::{MAX_SAFE, Meta, Open, OpenKind, True, Whole, chars_within, present, text};

pub use board::{
    DOING_LIMIT_DEFAULT, DoingLimit, STEPS_KEPT, WORK_NOTE_MAX, WORK_WORDS_MAX, WORKER_NAME_MAX,
    WorkActor, WorkColumn, WorkComment, WorkNote, WorkOrder, WorkStepEntry, WorkWords,
    WorkerChoice, WorkerName,
};
pub use export::{ExportFormat, WORK_EXPORT_FORMAT, WorkExportParams, WorkExportResult};
pub use gone::{WorkDeleteParams, WorkDeleteResult, WorkDeleted, WorkGone};
pub use limit::{WorkLimitParams, WorkLimitResult, WorkProject, WorkProjectChanged};
pub use resource::{BranchName, RESOURCES_MOST, WorkPath, WorkResource};

/// The most tasks the daemon keeps in one project, archived ones included. A new one past it is
/// refused, never an old one dropped: a task goes only by a person's word.
pub const WORK_PER_PROJECT_MAX: usize = 1_000;

/// The most projects the daemon keeps an identity for.
pub const PROJECTS_KEPT_MAX: usize = 1_000;

/// The longest a task's title is, in characters.
pub const WORK_TITLE_MAX: usize = 200;

/// The most tasks one page of `_ai.localix/work/list` holds.
pub const WORK_PAGE_MAX: usize = 100;

/// How long a change's receipt is kept, in milliseconds: the same operation sent again within it
/// is answered as the first time (a lost answer retried); after it, it is a new operation.
pub const RECEIPT_KEEP_MS: u64 = 24 * 60 * 60 * 1000;

/// The most receipts kept for one device; past it, its oldest goes.
pub const RECEIPTS_PER_DEVICE_MAX: usize = 256;

/// The code of a change refused because the task changed since the caller read it; `data` is a
/// [`WorkConflict`].
pub const WORK_CONFLICT: i32 = -32013;

/// `[A-Za-z0-9_-]`, 1 to 64 of them.
fn operation(text: &str) -> Option<&str> {
    let fits = text
        .bytes()
        .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-');
    (fits && chars_within(text, 1, 64)).then_some(text)
}

text!(
    /// A client's own name for one change, so the change sent again (its answer lost) is done
    /// once: 1 to 64 of `A-Z`, `a-z`, `0-9`, `_` and `-`, unique per device.
    OperationId,
    "an operation id (1 to 64 of A-Z, a-z, 0-9, _ and -)",
    operation
);

/// A title as a session's is (`_ai.localix/session/rename`): 1 to [`WORK_TITLE_MAX`]
/// characters, on one line.
fn title(text: &str) -> Option<&str> {
    (chars_within(text, 1, WORK_TITLE_MAX) && !text.contains(['\n', '\r'])).then_some(text)
}

text!(
    /// A task's title as a person gave it: 1 to 200 characters, on one line.
    WorkTitle,
    "a title (1 to 200 characters on one line)",
    title
);

/// A task's revision: 1 when made, one more at every change.
pub type Revision = Whole<1, MAX_SAFE>;

/// One task, as every call answers it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[serde(rename_all = "camelCase")]
pub struct WorkEntry {
    /// The task.
    pub work_id: WorkId,
    /// Its project.
    pub project_id: ProjectId,
    /// The project's root, by its real path.
    pub root: Root,
    /// Its title.
    pub title: WorkTitle,
    /// Its revision: 1 when made, one more at every change.
    pub revision: Revision,
    /// When it was made.
    pub created_at: Timestamp,
    /// When it last changed.
    pub updated_at: Timestamp,
    /// When it was archived; absent while it is not.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub archived_at: Option<Timestamp>,
    /// Its chat, one of the daemon's sessions; absent for a task without one.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session_id: Option<SessionId>,
    /// What it links to that the device may see, in the order added; absent when none. A kind a
    /// newer daemon added is read and kept (D3).
    #[serde(default, deserialize_with = "resource::some_read")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resources: Option<Vec<OpenKind<WorkResource>>>,
    /// Its column on the board; a column a newer daemon added is read and kept (D3).
    pub column: Open<WorkColumn>,
    /// Its place in the column: a client shows the column's tasks by it, the lowest first.
    pub order: WorkOrder,
    /// Its note; absent when empty.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<WorkNote>,
    /// The worker that holds it; absent when nobody does (the agent's, or no one's yet).
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub worker: Option<WorkerName>,
    /// Why it is blocked; absent while it is not.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub blocked: Option<WorkWords>,
    /// What was handed in; absent until something was.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub result: Option<WorkWords>,
    /// Its last steps, the oldest first, at most [`STEPS_KEPT`]; absent when none.
    #[serde(default, deserialize_with = "board::some_steps")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub steps: Option<Vec<WorkStepEntry>>,
}

/// `_ai.localix/work/list`'s params: one project, by its id or its root, a page at a time.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[serde(rename_all = "camelCase")]
pub struct WorkListParams {
    /// The project, by its id; exactly one of this and `root`.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_id: Option<ProjectId>,
    /// The project, by any folder of it, as `_ai.localix/projects/open` takes one.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub root: Option<Root>,
    /// Archived tasks instead of the others.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub archived: Option<bool>,
    /// Where the page starts: a previous page's `nextPage`. Apart from the changes' `cursor`.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub page: Option<String>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/work/list`'s result: a page of tasks, the last changed first.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[serde(rename_all = "camelCase")]
pub struct WorkListResult {
    /// The project; absent when no task was ever kept in that root.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_id: Option<ProjectId>,
    /// At most [`WORK_PAGE_MAX`] tasks, the last changed first.
    pub work: Vec<WorkEntry>,
    /// Where the next page starts; absent on the last.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub next_page: Option<String>,
    /// The work's changes as this page was read: keep the first page's, and after the last page
    /// ask `_ai.localix/work/since` with it for what changed while the pages were read.
    pub cursor: Cursor,
    /// The most tasks one worker, or the agent, holds in `doing` in this project.
    pub doing_limit: DoingLimit,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/work/get`'s params: one task.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[serde(rename_all = "camelCase")]
pub struct WorkGetParams {
    /// The task.
    pub work_id: WorkId,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/work/create`'s params: a task in a project, with or without a chat.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[serde(rename_all = "camelCase")]
pub struct WorkCreateParams {
    /// The client's name for this change.
    pub operation_id: OperationId,
    /// The project, by any folder of it.
    pub root: Root,
    /// Its title.
    pub title: WorkTitle,
    /// Its chat, one of the daemon's sessions in that project; absent for none.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session_id: Option<SessionId>,
    /// Its column; absent, `backlog`. It goes at the column's end.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub column: Option<WorkColumn>,
    /// Its note; absent or `""` for none.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<WorkNote>,
    /// Who makes it; absent, a person.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub actor: Option<WorkActor>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/work/update`'s params: a rename, an archive or a restore, its chat given or taken
/// off, its links, a move on the board, its note, worker, block, result or a comment, of the task
/// as read at `revision`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[serde(rename_all = "camelCase")]
pub struct WorkUpdateParams {
    /// The client's name for this change.
    pub operation_id: OperationId,
    /// The task.
    pub work_id: WorkId,
    /// The revision the caller read.
    pub revision: Revision,
    /// A new title; absent to keep it.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<WorkTitle>,
    /// Archive it (`true`) or restore it (`false`); absent to leave it.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub archived: Option<bool>,
    /// A chat to give it, in place of the one it has: one of the daemon's sessions in the task's
    /// root or under it, no other task's.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session_id: Option<SessionId>,
    /// Take its chat off, the chat itself left as it is; not with `sessionId`.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detach_chat: Option<True>,
    /// Links to add, each one the device may see; one it holds already is left as it is.
    #[serde(default, deserialize_with = "resource::some")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub add_resources: Option<Vec<WorkResource>>,
    /// Links to take off, each one the device may see; one it does not hold is left out.
    #[serde(default, deserialize_with = "resource::some")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub remove_resources: Option<Vec<WorkResource>>,
    /// A column to move it to: at its end, or before `before`.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub column: Option<WorkColumn>,
    /// The task of the column it goes to (`column`, or its own) to stand just before; absent,
    /// the end. Not the task itself.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub before: Option<WorkId>,
    /// A new note; `""` clears it.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<WorkNote>,
    /// The worker to hold it; `""` releases it.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub worker: Option<WorkerChoice>,
    /// Why it is blocked; `""` unblocks it.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub blocked: Option<WorkWords>,
    /// What was handed in; `""` clears it.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub result: Option<WorkWords>,
    /// A comment: a step with these words, a change even alone.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub comment: Option<WorkComment>,
    /// Who makes the change; absent, a person.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub actor: Option<WorkActor>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/work/get`'s, `/create`'s and `/update`'s result: the task after the call.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct WorkResult {
    /// The task.
    pub work: WorkEntry,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// [`WORK_CONFLICT`]'s `data`: the task as it is now.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct WorkConflict {
    /// The task now.
    pub work: WorkEntry,
}

/// `_ai.localix/work/changed`: a task made or changed, told to every client whose device may
/// read its project.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct WorkChanged {
    /// The task after the change, as the store kept it.
    pub work: WorkEntry,
    /// The work's changes once this one is counted: newer than every cursor before it.
    pub cursor: Cursor,
}

/// `_ai.localix/work/since`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct WorkSinceParams {
    /// A `work/list`, `work/since` or `work/changed` cursor.
    pub cursor: Cursor,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/work/since`'s result: each task changed after the cursor that the device may read
/// now, as it is now, the least recently changed first; and each deleted since, to forget.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct WorkSinceResult {
    /// The tasks.
    pub work: Vec<WorkEntry>,
    /// The tasks deleted after the cursor, in a project the device may read; absent when none.
    #[serde(default, deserialize_with = "gone::some")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub deleted: Option<Vec<WorkGone>>,
    /// The projects whose limit changed after the cursor that the device may read, as they are
    /// now; absent when none.
    #[serde(default, deserialize_with = "limit::some")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub projects: Option<Vec<WorkProject>>,
    /// The work's changes now.
    pub cursor: Cursor,
    /// The changes are not kept back to the cursor, the cursor is of another run, or the grants
    /// changed after it: forget every task held and read the lists again.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub reset: Option<True>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

crate::wire::objects!(
    WorkEntry,
    WorkListParams,
    WorkListResult,
    WorkGetParams,
    WorkCreateParams,
    WorkUpdateParams,
    WorkResult,
    WorkConflict,
    WorkChanged,
    WorkSinceParams,
    WorkSinceResult
);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_operation_id_is_1_to_64_of_letters_digits_underscore_and_dash() {
        for good in ["a", "op-1_X", &"a".repeat(64)] {
            assert!(OperationId::try_from(good.to_owned()).is_ok(), "{good}");
        }
        for bad in ["", "a b", "a.b", "é", &"a".repeat(65)] {
            assert!(OperationId::try_from(bad.to_owned()).is_err(), "{bad}");
        }
    }

    #[test]
    fn a_title_is_1_to_200_characters_on_one_line() {
        for good in ["a", " a ", &"é".repeat(200)] {
            assert!(WorkTitle::try_from(good.to_owned()).is_ok(), "{good}");
        }
        for bad in ["", "a\nb", "a\r", &"a".repeat(201)] {
            assert!(WorkTitle::try_from(bad.to_owned()).is_err(), "{bad}");
        }
    }
}
