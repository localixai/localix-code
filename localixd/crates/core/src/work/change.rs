//! The work's writes, one at a time. A change is checked (`asked.rs`) against what the store
//! kept and written with its receipt in one transaction; while it is on its way every other
//! change waits its turn here, at most [`QUEUE_MAX`], so two changes of one task, or the same
//! operation sent twice, never pass their checks against the same state. Only once the store
//! kept a write does the book take it: the caller is answered (if its grant still lets it read
//! the task, S1), the change is numbered (`log.rs`) and told to every client that may read it,
//! with its cursor. A write the store refuses changes nothing, receipts included, and is
//! answered `-32603`.

use localixd_contracts::access::{Capability, DeviceGrant};
use localixd_contracts::acp::Error;
use localixd_contracts::ext::notifications::{Notify, WorkChangedNote, WorkDeletedNote};
use localixd_contracts::ext::work::{
    WORK_CONFLICT, WorkChanged, WorkConflict, WorkDeleteResult, WorkDeleted, WorkGone, WorkResult,
};
use localixd_contracts::store::{WorkChange, WorkRecord, WorkWrite};
use serde_json::json;

use super::asked::Change;
use super::book::Book;
use super::{Work, may, reads};
use crate::access::refusal;
use crate::effect::StoreCall;
use crate::machine::{self, Caller};
use crate::{ConnId, Level, Log, World};

/// How many changes may wait while one is written; past it a change is refused, to be sent
/// again (`-32603`): a client that sends more is not waited for without bound (S6).
pub const QUEUE_MAX: usize = 64;

/// A write on its way to the store, and the caller to answer once it is kept.
#[derive(Debug, Clone, PartialEq)]
pub struct Kept {
    pub(super) from: Caller,
    pub(super) write: WorkWrite,
}

/// `-32602` with a reason.
pub(super) fn invalid(reason: &str) -> Error {
    Error::invalid_params().data(json!({ "reason": reason }))
}

/// [`WORK_CONFLICT`] with the task as it is now, as `grant` may see it; `-32603` for a task the
/// book cannot say, never a conflict without the task.
pub(super) fn conflict(book: &Book, now: &WorkRecord, grant: &DeviceGrant) -> Error {
    let data =
        (book.entry(now, grant)).and_then(|work| serde_json::to_value(WorkConflict { work }).ok());
    let Some(data) = data else {
        return super::receipt::internal("the task cannot be said");
    };
    Error::new(
        WORK_CONFLICT,
        "the task changed since it was read".to_owned(),
    )
    .data(data)
}

impl Work {
    /// A change to make: checked and written now, or kept waiting while another is written.
    pub(super) fn submit(&mut self, world: &mut World, from: Caller, change: Change) {
        if !self.writing {
            return self.begin(world, from, change);
        }
        if self.queue.len() >= QUEUE_MAX {
            let error = Error::internal_error()
                .data(json!({ "details": "too many changes waiting; send it again" }));
            return world.answer(from.conn, from.req, Err(error));
        }
        self.queue.push_back((from, change));
    }

    /// Checks a change and writes it; the next waiting goes when this one is answered here.
    fn begin(&mut self, world: &mut World, from: Caller, change: Change) {
        if let Some(kept) = self.checked(world, from, change) {
            let call = StoreCall::SaveWork(Box::new(kept.write.clone()));
            world.store(
                call,
                machine::Waiting::Work(super::Waiting::Kept(Box::new(kept))),
            );
            self.writing = true;
        }
    }

    /// The changes waiting, checked in turn until one is written.
    fn next(&mut self, world: &mut World) {
        while !self.writing {
            let Some((from, change)) = self.queue.pop_front() else {
                return;
            };
            self.begin(world, from, change);
        }
    }

    /// The store's word on a write: kept, the book takes it, it is answered, numbered and told;
    /// refused, nothing changes and it is answered `-32603`. Then the next change goes.
    pub(super) fn kept(&mut self, world: &mut World, kept: Kept, done: bool) {
        self.writing = false;
        let Kept { from, write } = kept;
        if done {
            self.book.apply(&write);
            match write.change {
                WorkChange::Keep { work, renumbered } => {
                    self.answer_kept(world, from, &work);
                    // The task first, then each the column made room by, each a change of its own.
                    // A kept task's project is in the book: the write made or found it.
                    for task in std::iter::once(&work).chain(&renumbered) {
                        let Some(root) = self.book.root(&task.project).map(str::to_owned) else {
                            let log = Log::new(Level::Warn, "work.no_project");
                            world.log(log.with("work", task.id.as_str()));
                            continue;
                        };
                        let cursor = self.log(world).task(task.id.clone(), root);
                        self.tell(world, task, &cursor);
                    }
                }
                WorkChange::Delete(work) => {
                    let root = self.book.root(&work.project).map(str::to_owned);
                    if let Some(gone) = root.and_then(|root| Book::gone(&work, &root)) {
                        answer_gone(world, from, &gone);
                        let cursor = self.log(world).gone(gone.clone());
                        tell_gone(world, &gone, &cursor);
                    } else {
                        let error = super::receipt::internal("the task cannot be said");
                        world.answer(from.conn, from.req, Err(error));
                    }
                }
                WorkChange::Project(project) => {
                    self.kept_project(world, from, &project.id);
                }
            }
        } else {
            let what = match &write.change {
                WorkChange::Keep { work, .. } | WorkChange::Delete(work) => work.id.as_str(),
                WorkChange::Project(project) => project.id.as_str(),
            };
            world.log(Log::new(Level::Warn, "work.not_kept").with("work", what));
            let error = Error::internal_error()
                .data(json!({ "details": "the store did not keep the task" }));
            world.answer(from.conn, from.req, Err(error));
        }
        self.next(world);
    }

    /// The caller's answer to a write kept: the task as its grant lets it see it now, or the
    /// refusal of a grant narrowed while it was written.
    fn answer_kept(&self, world: &mut World, from: Caller, task: &WorkRecord) {
        let Some(grant) = world
            .peers()
            .get(from.conn)
            .map(|peer| peer.grant().clone())
        else {
            return;
        };
        let Some(root) = self.book.root(&task.project) else {
            let error = super::receipt::internal("the task's project is not kept");
            return world.answer(from.conn, from.req, Err(error));
        };
        if !may(&grant, Capability::SessionsRead, root) {
            let error = refusal(
                localixd_contracts::access::RefusalReason::NotGranted,
                Some(Capability::SessionsRead),
            );
            return world.answer(from.conn, from.req, Err(error));
        }
        if let Some(work) = self.book.entry(task, &grant) {
            world.answer_with(from.conn, from.req, &WorkResult { work, meta: None });
        } else {
            let error = super::receipt::internal("the task cannot be said");
            world.answer(from.conn, from.req, Err(error));
        }
    }

    /// `_ai.localix/work/changed` to every client that speaks the extension and may read the
    /// task's project, the one that made the change included, each as its grant lets it see it.
    fn tell(
        &self,
        world: &mut World,
        task: &WorkRecord,
        cursor: &localixd_contracts::stream::Cursor,
    ) {
        let Some(root) = self.book.root(&task.project) else {
            return;
        };
        let hearers: Vec<(ConnId, DeviceGrant)> = (world.peers().iter())
            .filter(|(_, peer)| peer.speaks_extension() && reads(peer.grant(), root))
            .map(|(conn, peer)| (conn, peer.grant().clone()))
            .collect();
        for (conn, grant) in hearers {
            let Some(work) = self.book.entry(task, &grant) else {
                continue;
            };
            if let Ok(params) = world.serialized(&WorkChanged {
                work,
                cursor: cursor.clone(),
            }) {
                world.notify(conn, WorkChangedNote::NAME, params);
            }
        }
    }
}

/// The caller's answer to a deletion kept: the task gone, or the refusal of a grant narrowed
/// while it was written.
fn answer_gone(world: &mut World, from: Caller, gone: &WorkGone) {
    let Some(grant) = (world.peers().get(from.conn)).map(|peer| peer.grant().clone()) else {
        return;
    };
    if !reads(&grant, gone.root.as_str()) {
        let error = refusal(
            localixd_contracts::access::RefusalReason::NotGranted,
            Some(Capability::SessionsRead),
        );
        return world.answer(from.conn, from.req, Err(error));
    }
    let deleted = WorkDeleteResult {
        deleted: gone.clone(),
        meta: None,
    };
    world.answer_with(from.conn, from.req, &deleted);
}

/// `_ai.localix/work/deleted` to every client that speaks the extension and may read the task's
/// project, the one that deleted it included.
fn tell_gone(world: &mut World, gone: &WorkGone, cursor: &localixd_contracts::stream::Cursor) {
    let hearers: Vec<ConnId> = (world.peers().iter())
        .filter(|(_, peer)| peer.speaks_extension() && reads(peer.grant(), gone.root.as_str()))
        .map(|(conn, _)| conn)
        .collect();
    let told = WorkDeleted {
        deleted: gone.clone(),
        cursor: cursor.clone(),
    };
    if let Ok(params) = world.serialized(&told) {
        for conn in hearers {
            world.notify(conn, WorkDeletedNote::NAME, params.clone());
        }
    }
}
