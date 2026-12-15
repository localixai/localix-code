//! What the store keeps of the person's work (D5, `_ai.localix/work/*`): each project's identity
//! apart from the recent list, each task with its revision and its one chat, and a receipt of
//! each change for a day, so a change sent again is answered as it was. Read whole at boot (it is
//! bounded: `ext::work`'s limits) and written one change at a time, each in one transaction with
//! its receipt, so a crash leaves the change and its receipt both or neither.

use crate::ext::work::{DoingLimit, WorkActor, WorkColumn, WorkResource, WorkerName};
use crate::ids::{DeviceId, HarnessId, ProjectId, SessionId, WorkId};

/// A project's identity: the id the daemon made for a root the first time work was kept in it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProjectIdentity {
    /// Its id.
    pub id: ProjectId,
    /// Its root, by its real path (S2).
    pub root: String,
    /// When it was made, in milliseconds since the Unix epoch.
    pub made: u64,
    /// The most tasks one worker, or the agent, holds in `doing` (1 until set).
    pub doing_limit: DoingLimit,
}

/// A task as the store keeps it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WorkRecord {
    /// Its id.
    pub id: WorkId,
    /// Its project.
    pub project: ProjectId,
    /// Its title as given (the core parses it again on the way in: a damaged row reads as
    /// nothing, S4).
    pub title: String,
    /// Its revision, 1 when made.
    pub revision: u64,
    /// When it was made, in milliseconds since the Unix epoch.
    pub made: u64,
    /// When it last changed.
    pub updated: u64,
    /// When it was archived; none while it is not.
    pub archived: Option<u64>,
    /// Its chat; none for a task without one. One chat is one task's at most.
    pub chat: Option<Chat>,
    /// What it links to, in the order added, at most `RESOURCES_MOST`; a damaged row is left out.
    pub resources: Vec<WorkResource>,
    /// Its column on the board.
    pub column: WorkColumn,
    /// Its place in the column, the lowest first.
    pub order: u64,
    /// Its note; empty for none.
    pub note: String,
    /// The worker that holds it; none when nobody does.
    pub worker: Option<WorkerName>,
    /// Why it is blocked; empty while it is not.
    pub blocked: String,
    /// What was handed in; empty for nothing.
    pub result: String,
    /// Its last steps, the oldest first, at most `STEPS_KEPT`; a damaged row is left out.
    pub steps: Vec<TaskStep>,
}

/// One step of a task, as the store keeps it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TaskStep {
    /// When, in milliseconds since the Unix epoch.
    pub at: u64,
    /// Who.
    pub by: WorkActor,
    /// The device it came from.
    pub device: DeviceId,
    /// The column it moved to; none when it stayed.
    pub to: Option<WorkColumn>,
    /// What was said; none for nothing.
    pub text: Option<String>,
}

/// A task's chat: one of the daemon's sessions, and the harness it runs in, by which a device's
/// grant decides whether it may see that the task has it (S1).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Chat {
    /// The session.
    pub session: SessionId,
    /// Its harness.
    pub harness: HarnessId,
}

/// A change's receipt: what one device's operation was and what it was answered.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Receipt {
    /// The device that made the change.
    pub device: DeviceId,
    /// The device's name for it (`OperationId`).
    pub operation: String,
    /// The change's params as JSON text, the same text for the same params.
    pub body: String,
    /// What it was answered, as JSON text.
    pub answer: String,
    /// Until when it is kept, in milliseconds since the Unix epoch.
    pub kept_until: u64,
}

/// Everything the store keeps of the work, as the core boots with it.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct WorkKept {
    /// Every project identity.
    pub projects: Vec<ProjectIdentity>,
    /// Every task.
    pub work: Vec<WorkRecord>,
    /// Every receipt still kept.
    pub receipts: Vec<Receipt>,
}

/// What a change does.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum WorkChange {
    /// A task kept as it says, over what was kept of it, its links and steps with it; and the
    /// tasks of its column renumbered to make room for it (their place, revision and moment
    /// alone change).
    Keep {
        /// The task after the change.
        work: WorkRecord,
        /// The other tasks given a new place.
        renumbered: Vec<WorkRecord>,
    },
    /// A task deleted, with its links and steps (its chat stays a session): as it was at its
    /// deletion, with the revision it went at.
    Delete(WorkRecord),
    /// Only a project changed: its identity, made or kept over what was kept of it, with its
    /// limit.
    Project(ProjectIdentity),
}

/// One change, written whole in one transaction.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WorkWrite {
    /// A project identity a task's change made; none when its project had one. A change of the
    /// project itself is [`WorkChange::Project`].
    pub project: Option<ProjectIdentity>,
    /// What it does.
    pub change: WorkChange,
    /// The change's receipt.
    pub receipt: Receipt,
    /// Receipts that go with it: expired, or past their device's bound.
    pub forget: Vec<(DeviceId, String)>,
}
