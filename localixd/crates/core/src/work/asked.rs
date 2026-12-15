//! A change of the work checked against what the store kept, just before it is written: the
//! device's grant first (so a receipt never answers a device that may no longer read the task),
//! then the receipt (`receipt.rs`: the same operation is answered as the first time, other params
//! under it refused), then the change itself. What passes becomes one [`Kept`] write; what does
//! not is answered here. Only one write is on its way at a time (`change.rs`), so every check here
//! reads the state the write will land on.

use localixd_contracts::access::{Capability, DeviceGrant, RefusalReason};
use localixd_contracts::acp::Error;
use localixd_contracts::ext::work::{
    DOING_LIMIT_DEFAULT, DoingLimit, PROJECTS_KEPT_MAX, WORK_PER_PROJECT_MAX, WorkActor,
    WorkColumn, WorkCreateParams, WorkDeleteParams, WorkLimitParams, WorkResult,
};
use localixd_contracts::ids::{ProjectId, WorkId};
use localixd_contracts::store::{Chat, ProjectIdentity, WorkRecord};

use super::board::{Asked, acts_on};
use super::change::{Kept, conflict, invalid};
use super::receipt::{Checked, Does, Step, body_of, fresh};
use super::{Updated, Work, may};
use crate::World;
use crate::access::refusal;
use crate::machine::Caller;

/// A chat a change names, as the store knows that session: the chat and its folder.
#[derive(Debug, Clone, PartialEq)]
pub(super) struct Found {
    pub(super) chat: Chat,
    pub(super) cwd: String,
}

/// A change waiting its turn to be checked and written.
#[derive(Debug, Clone, PartialEq)]
pub(super) enum Change {
    /// A task made in `root`, with its chat as the store knows it.
    Create {
        root: String,
        asked: WorkCreateParams,
        chat: Option<Chat>,
    },
    /// A task renamed, archived or restored, given a chat (found in the store) or its chat taken off.
    Update { asked: Updated, chat: Option<Found> },
    /// A task deleted.
    Delete(WorkDeleteParams),
    /// A project's limit set: the project by its id, or the root found for the folder named.
    Limit {
        root: Option<String>,
        asked: WorkLimitParams,
    },
}

/// `capability` refused.
fn refused(capability: Capability) -> Error {
    refusal(RefusalReason::NotGranted, Some(capability))
}

impl Work {
    /// The change checked: the write to make, or none when it was answered here.
    pub(super) fn checked(&self, world: &mut World, from: Caller, change: Change) -> Option<Kept> {
        let grant = world.peers().get(from.conn)?.grant().clone();
        let found = match change {
            Change::Create { root, asked, chat } => self.create(world, &grant, &root, &asked, chat),
            Change::Update { asked, chat } => self.update(world, &grant, &asked, chat),
            Change::Delete(asked) => self.delete(world, &grant, &asked),
            Change::Limit { root, asked } => self.limit(world, &grant, root.as_deref(), &asked),
        };
        match found {
            Ok(Ok(write)) => Some(Kept { from, write }),
            Ok(Err(answer)) => {
                world.answer(from.conn, from.req, Ok(answer));
                None
            }
            Err(error) => {
                world.answer(from.conn, from.req, Err(error));
                None
            }
        }
    }

    /// A task the device may read, with its root; any other is one that does not exist.
    fn readable(&self, grant: &DeviceGrant, id: &WorkId) -> Result<(WorkRecord, String), Error> {
        (self.book.work.get(id))
            .and_then(|task| {
                let root = self.book.root(&task.project)?;
                may(grant, Capability::SessionsRead, root).then(|| (task.clone(), root.to_owned()))
            })
            .ok_or_else(|| invalid("no such task"))
    }

    fn create(
        &self,
        world: &mut World,
        grant: &DeviceGrant,
        root: &str,
        asked: &WorkCreateParams,
        chat: Option<Chat>,
    ) -> Checked {
        for capability in [Capability::SessionsStart, Capability::SessionsRead] {
            if !may(grant, capability, root) {
                return Err(refused(capability));
            }
        }
        let (body, now) = (body_of(asked), world.wall_millis());
        if let Some(answer) = self.again(grant, asked.operation_id.as_str(), &body, now) {
            return answer.map(Err);
        }
        if (chat.as_ref()).is_some_and(|chat| self.book.chats.contains_key(&chat.session)) {
            return Err(invalid("that chat is another task's"));
        }
        let (project, made) = self.project_for(world, root, now)?;
        if self.book.count(&project) >= WORK_PER_PROJECT_MAX {
            return Err(invalid(&format!(
                "at most {WORK_PER_PROJECT_MAX} tasks a project"
            )));
        }
        let id = WorkId::new(fresh(world, "w", |id| {
            self.book.work.contains_key(&WorkId::new(id.to_owned()))
        }));
        let mut task = WorkRecord {
            id,
            project,
            title: asked.title.as_str().to_owned(),
            revision: 1,
            made: now,
            updated: now,
            archived: None,
            chat,
            resources: Vec::new(),
            column: WorkColumn::Backlog,
            order: 0,
            note: (asked.note.as_ref()).map_or_else(String::new, |note| note.as_str().to_owned()),
            worker: None,
            blocked: String::new(),
            result: String::new(),
            steps: Vec::new(),
        };
        let actor = asked.actor.clone().unwrap_or(WorkActor::Person);
        let board = Asked {
            actor: &actor,
            device: &grant.device,
            now,
            column: asked.column,
            before: None,
            said: Vec::new(),
            blocks: false,
            names_worker: false,
        };
        let renumbered = self.boarded(None, &mut task, &board)?;
        let step = Step {
            task,
            made,
            root,
            does: Does::Keep,
            renumbered,
        };
        self.written(grant, asked.operation_id.as_str(), body, now, step)
    }

    fn update(
        &self,
        world: &mut World,
        grant: &DeviceGrant,
        updated: &Updated,
        chat: Option<Found>,
    ) -> Checked {
        let asked = &updated.asked;
        let (task, root) = self.readable(grant, &asked.work_id)?;
        if !may(grant, Capability::SessionsConfigure, &root) {
            return Err(refused(Capability::SessionsConfigure));
        }
        if asked.session_id.is_some() && asked.detach_chat.is_some() {
            return Err(invalid("name sessionId or detachChat, not both"));
        }
        let (body, now) = (body_of(asked), world.wall_millis());
        if let Some(answer) = self.again(grant, asked.operation_id.as_str(), &body, now) {
            return answer.map(Err);
        }
        if asked.revision.get() != task.revision {
            return Err(conflict(&self.book, &task, grant));
        }
        let mut after = task.clone();
        if let Some(title) = &asked.title {
            title.as_str().clone_into(&mut after.title);
        }
        match asked.archived {
            Some(true) if after.archived.is_none() => after.archived = Some(now),
            Some(false) => after.archived = None,
            Some(true) | None => {}
        }
        if asked.detach_chat.is_some() {
            after.chat = None;
        }
        if let Some(found) = chat {
            self.chat_fits(world, grant, &root, &task.id, &found)?;
            after.chat = Some(found.chat);
        }
        super::links::relinked(world, grant, &root, &mut after, asked, &updated.terminals)?;
        let renumbered = self.updated_board(&task, &mut after, asked, &grant.device, now)?;
        if after == task && renumbered.is_empty() {
            // Nothing changes: answered as it is, written and told to no one.
            let work = (self.book.entry(&task, grant))
                .ok_or_else(|| invalid("the task cannot be said"))?;
            let answer = serde_json::to_value(WorkResult { work, meta: None });
            return Ok(Err(
                answer.map_err(|_unsaid| invalid("the task cannot be said"))?
            ));
        }
        after.revision = task.revision.saturating_add(1);
        after.updated = now;
        let step = Step {
            task: after,
            made: None,
            root: &root,
            does: Does::Keep,
            renumbered,
        };
        self.written(grant, asked.operation_id.as_str(), body, now, step)
    }

    /// A chat given to task `id` in `root`: in that folder or under it, in a harness the device
    /// may list there, and no other task's.
    fn chat_fits(
        &self,
        world: &World,
        grant: &DeviceGrant,
        root: &str,
        id: &WorkId,
        found: &Found,
    ) -> Result<(), Error> {
        if !crate::index::under_folder(&found.cwd, root, world.paths) {
            return Err(invalid("that chat is in another folder"));
        }
        if !crate::index::may_list(grant, Some(&found.cwd), &found.chat.harness) {
            return Err(refused(Capability::SessionsRead));
        }
        let owner = self.book.chats.get(&found.chat.session);
        if owner.is_some_and(|owner| owner != id) {
            return Err(invalid("that chat is another task's"));
        }
        Ok(())
    }

    /// A delete: its receipt first, since the task it answers is gone (the receipt checks the
    /// grant on that task's root itself), then the task as the device may read it.
    fn delete(&self, world: &mut World, grant: &DeviceGrant, asked: &WorkDeleteParams) -> Checked {
        let (body, now) = (body_of(asked), world.wall_millis());
        if let Some(answer) = self.again(grant, asked.operation_id.as_str(), &body, now) {
            return answer.map(Err);
        }
        let (task, root) = self.readable(grant, &asked.work_id)?;
        if !may(grant, Capability::SessionsDelete, &root) {
            return Err(refused(Capability::SessionsDelete));
        }
        if asked.revision.get() != task.revision {
            return Err(conflict(&self.book, &task, grant));
        }
        acts_on(asked.actor.as_ref().unwrap_or(&WorkActor::Person), &task)?;
        let mut gone = task;
        gone.revision = gone.revision.saturating_add(1);
        gone.updated = now;
        let step = Step {
            task: gone,
            made: None,
            root: &root,
            does: Does::Delete,
            renumbered: Vec::new(),
        };
        self.written(grant, asked.operation_id.as_str(), body, now, step)
    }

    /// The project of `root`: the one kept, or one made now (refused past
    /// [`PROJECTS_KEPT_MAX`]).
    pub(super) fn project_for(
        &self,
        world: &mut World,
        root: &str,
        now: u64,
    ) -> Result<(ProjectId, Option<ProjectIdentity>), Error> {
        if let Some(project) = self.book.roots.get(root) {
            return Ok((project.clone(), None));
        }
        if self.book.projects.len() >= PROJECTS_KEPT_MAX {
            return Err(invalid(&format!(
                "at most {PROJECTS_KEPT_MAX} projects hold tasks"
            )));
        }
        let id = ProjectId::new(fresh(world, "p", |id| {
            (self.book.projects).contains_key(&ProjectId::new(id.to_owned()))
        }));
        let made = ProjectIdentity {
            id: id.clone(),
            root: root.to_owned(),
            made: now,
            doing_limit: DoingLimit::constant::<DOING_LIMIT_DEFAULT>(),
        };
        Ok((id, Some(made)))
    }
}
