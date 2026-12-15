//! Reading the work: a page of a project's tasks, one task, and what changed after a cursor.
//! Each reads only what the store kept and only what the asker's grant lets it read now (S1):
//! a task elsewhere is one that does not exist. A list carries the changes' cursor apart from
//! its page mark; a client keeps the first page's and asks `work/since` with it after the last
//! page, so a task changed while it paged is never missed.

use localixd_contracts::access::{Capability, DeviceGrant, RefusalReason};
use localixd_contracts::ext::work::{
    WorkListParams, WorkListResult, WorkResult, WorkSinceParams, WorkSinceResult,
};
use localixd_contracts::ids::{ProjectId, WorkId};
use localixd_contracts::wire::True;

use super::asked::Change;
use super::book::Book;
use super::change::invalid;
use super::log::Since;
use super::{ChatFor, Then, Work, reads};
use crate::World;
use crate::access::refusal;
use crate::effect::StoreCall;
use crate::io::ProjectRead;
use crate::machine::{self, Caller};

/// The grant of a caller still there.
pub(super) fn grant_of(world: &World, from: Caller) -> Option<DeviceGrant> {
    world
        .peers()
        .get(from.conn)
        .map(|peer| peer.grant().clone())
}

impl Work {
    /// A page of one project's tasks, with the changes' cursor as it was read.
    pub(super) fn list(
        &mut self,
        world: &mut World,
        from: Caller,
        project: &ProjectId,
        asked: &WorkListParams,
    ) {
        let Some(grant) = grant_of(world, from) else {
            return;
        };
        let Some(root) = self.book.root(project).map(str::to_owned) else {
            return world.answer(from.conn, from.req, Err(invalid("no such project")));
        };
        if !reads(&grant, &root) {
            let error = refusal(RefusalReason::NotGranted, Some(Capability::SessionsRead));
            return world.answer(from.conn, from.req, Err(error));
        }
        let archived = asked.archived.unwrap_or(false);
        let (work, next_page) = self
            .book
            .page(project, archived, asked.page.as_deref(), &grant);
        let cursor = self.log(world).cursor();
        let page = WorkListResult {
            project_id: Some(project.clone()),
            work,
            next_page,
            cursor,
            doing_limit: self.book.doing_limit(Some(project)),
            meta: None,
        };
        world.answer_with(from.conn, from.req, &page);
    }

    /// One task, or none to a device that may not read it.
    pub(super) fn get(&self, world: &mut World, from: Caller, id: &WorkId) {
        let Some(grant) = grant_of(world, from) else {
            return;
        };
        let found = (self.book.work.get(id))
            .filter(|task| reads(&grant, self.book.root(&task.project).unwrap_or_default()))
            .and_then(|task| self.book.entry(task, &grant));
        match found {
            Some(work) => world.answer_with(from.conn, from.req, &WorkResult { work, meta: None }),
            None => world.answer(from.conn, from.req, Err(invalid("no such task"))),
        }
    }

    /// The tasks changed after a cursor that the device may read now, as they are now; or a
    /// reset when the cursor is lost.
    pub(super) fn since(&mut self, world: &mut World, from: Caller, asked: &WorkSinceParams) {
        let Some(grant) = grant_of(world, from) else {
            return;
        };
        let log = self.log(world);
        let (changed, cursor) = (
            log.since(&asked.cursor, |root| reads(&grant, root)),
            log.cursor(),
        );
        let answer = match changed {
            None => WorkSinceResult {
                work: Vec::new(),
                deleted: None,
                projects: None,
                cursor,
                reset: Some(True),
                meta: None,
            },
            Some(seen) => {
                let (mut work, mut deleted, mut projects) = (Vec::new(), Vec::new(), Vec::new());
                for since in seen {
                    match since {
                        Since::Task(id) => work.extend(
                            (self.book.work.get(&id))
                                .and_then(|task| self.book.entry(task, &grant)),
                        ),
                        Since::Gone(gone) => deleted.push(gone),
                        Since::Project(id) => projects
                            .extend((self.book.projects.get(&id)).and_then(Book::said_project)),
                    }
                }
                WorkSinceResult {
                    work,
                    deleted: (!deleted.is_empty()).then_some(deleted),
                    projects: (!projects.is_empty()).then_some(projects),
                    cursor,
                    reset: None,
                    meta: None,
                }
            }
        };
        world.answer_with(from.conn, from.req, &answer);
    }

    /// A folder's root found: the call it was found for goes on.
    pub(super) fn rooted(
        &mut self,
        world: &mut World,
        from: Caller,
        then: Then,
        read: ProjectRead,
    ) {
        let ProjectRead::Root { path: root, .. } = read else {
            return world.answer(from.conn, from.req, Err(invalid("no such folder")));
        };
        match then {
            Then::List(asked) => match self.book.roots.get(&root).cloned() {
                Some(project) => self.list(world, from, &project, &asked),
                None => self.list_empty(world, from, &root),
            },
            Then::Limit(asked) => {
                let root = Some(root);
                self.submit(world, from, Change::Limit { root, asked });
            }
            Then::Export(asked) => match self.book.roots.get(&root).cloned() {
                Some(project) => self.export(world, from, &project, asked.page.as_deref()),
                None => world.answer(from.conn, from.req, Err(invalid("no work in that folder"))),
            },
            Then::Create(asked) => match asked.session_id.clone() {
                None => self.submit(
                    world,
                    from,
                    Change::Create {
                        root,
                        asked,
                        chat: None,
                    },
                ),
                Some(session) => {
                    let then = Box::new(ChatFor::Create { root, asked });
                    let waiting = super::Waiting::Chat { from, then };
                    world.store(StoreCall::Get(session), machine::Waiting::Work(waiting));
                }
            },
        }
    }

    /// A folder with no task yet: an empty page to a device that may read it.
    fn list_empty(&mut self, world: &mut World, from: Caller, root: &str) {
        let Some(grant) = grant_of(world, from) else {
            return;
        };
        if !reads(&grant, root) {
            let error = refusal(RefusalReason::NotGranted, Some(Capability::SessionsRead));
            return world.answer(from.conn, from.req, Err(error));
        }
        let cursor = self.log(world).cursor();
        let empty = WorkListResult {
            project_id: None,
            work: Vec::new(),
            next_page: None,
            cursor,
            doing_limit: self.book.doing_limit(None),
            meta: None,
        };
        world.answer_with(from.conn, from.req, &empty);
    }
}
