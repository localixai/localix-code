//! Where each answer the sessions waited for goes: the rest of the request it was for. A store
//! that failed or a reply of the wrong kind is a bug of ours or the store's: logged by kind
//! (never what it carried, S7) and answered `-32603`.

use localixd_contracts::acp::{Error, ErrorCode};

use super::moves::close_in;
use super::wait::{InitialWait, MadeWait, SparedWait};
use super::{Sessions, Wait};
use crate::World;
use crate::effect::{Level, Log};
use crate::input::StoreAnswer;
use crate::io::ReadAnswer;
use crate::machine::{Caller, Reply};

/// Who waits for an answer, when a client does.
fn caller(wait: &Wait) -> Option<Caller> {
    match wait {
        Wait::Made(made) => Some(made.from),
        Wait::Stored(stored) => Some(stored.from),
        Wait::Prompted(prompted) => prompted.by.client(),
        Wait::Moved(moved) => Some(moved.from),
        Wait::MoveSet(move_set) => Some(move_set.from),
        Wait::Deleted(deleted) => Some(deleted.from),
        Wait::Configured { from, .. }
        | Wait::Deleting { from, .. }
        | Wait::Passed { from }
        | Wait::Optioned { from, .. }
        | Wait::OptionsOf { from, .. }
        | Wait::Folder { from, .. } => Some(*from),
        Wait::Initial(initial) => Some(initial.making.0),
        Wait::Found { work, .. } => work.from(),
        Wait::Closed { from, .. } => *from,
        Wait::Resumed { .. }
        | Wait::Read { .. }
        | Wait::Remade { .. }
        | Wait::Reset(_)
        | Wait::Written
        | Wait::Cleared(_)
        | Wait::Learned { .. }
        | Wait::Spared(_)
        | Wait::Answer { .. }
        | Wait::Tied { .. }
        | Wait::Settled { .. }
        | Wait::Checked { .. }
        | Wait::LetGo { .. } => None,
    }
}

/// What kind of reply came, for the log.
fn kind(reply: &Reply) -> &'static str {
    match reply {
        Reply::Rpc(Ok(_)) => "result",
        Reply::Rpc(Err(_)) => "error",
        Reply::Store(StoreAnswer::Failed(_)) => "store-failed",
        Reply::Store(_) => "store",
        Reply::Read(ReadAnswer::Folder(_)) => "folder",
        Reply::Read(ReadAnswer::Print(_)) => "print",
        Reply::Read(ReadAnswer::Found(_)) => "found",
        Reply::Read(ReadAnswer::Files(_)) => "files",
        Reply::Read(ReadAnswer::Machine(_)) => "machine",
        Reply::Read(ReadAnswer::Daemon(_)) => "daemon",
        Reply::Read(ReadAnswer::Log(_)) => "log",
        Reply::Read(ReadAnswer::Harnesses(_)) => "harnesses",
        Reply::Read(ReadAnswer::HarnessChanged(_)) => "harness-changed",
        Reply::Read(ReadAnswer::RegistryAgents(_)) => "registry-agents",
        Reply::Read(ReadAnswer::Asked(_)) => "asked",
        Reply::Read(ReadAnswer::Lineage(_)) => "lineage",
        Reply::Read(ReadAnswer::Project(_)) => "project",
        Reply::Git(_) => "git",
    }
}

impl Sessions {
    pub(super) fn reply(&mut self, world: &mut World, wait: Wait, reply: Reply) {
        let Some((wait, reply)) = self.reply_passed(world, wait, reply) else {
            return;
        };
        match (wait, reply) {
            (Wait::Stored(stored), Reply::Store(StoreAnswer::Id(id))) => {
                self.stored(world, *stored, &id);
            }
            (Wait::Found { id, work }, Reply::Store(StoreAnswer::Record(record))) => {
                self.found(world, id, *work, record);
            }
            (Wait::Resumed { id, replay }, Reply::Rpc(result)) => {
                self.resumed(world, &id, replay, result);
            }
            (Wait::Read { id }, Reply::Rpc(result)) => self.read(world, &id, &result),
            (
                Wait::Remade {
                    id,
                    harness,
                    replay,
                },
                Reply::Rpc(result),
            ) => self.remade(world, (&id, &harness, replay), result),
            (Wait::Reset(reset), Reply::Rpc(result)) => self.reset(world, *reset, result),
            (wait @ Wait::Prompted(_), Reply::Rpc(result)) => {
                self.prompted(world, wait, result);
            }
            (Wait::Closed { from, id }, Reply::Rpc(_)) => {
                if let Some(id) = id {
                    self.went(world, &id);
                }
                if let Some(from) = from {
                    world.answer(from.conn, from.req, Ok(serde_json::json!({})));
                }
            }
            (Wait::Configured { from, id }, Reply::Rpc(result)) => {
                self.configured(world, from, &id, result);
            }
            (Wait::Moved(moved), Reply::Rpc(result)) => self.moved(world, *moved, result),
            (Wait::MoveSet(set), Reply::Rpc(result)) => self.move_set(world, *set, result),
            (Wait::Deleting { from, id, aside }, Reply::Store(StoreAnswer::Record(record))) => {
                self.deleting(world, (from, aside), &id, record);
            }
            (Wait::Deleted(deleted), Reply::Rpc(Ok(_))) => self.deleted(world, *deleted),
            // A harness that has no such method keeps what it has; the daemon's session goes all
            // the same, or the person could never be rid of it.
            (Wait::Deleted(deleted), Reply::Rpc(Err(error)))
                if error.code == ErrorCode::MethodNotFound =>
            {
                close_in(world, &deleted.harness, &deleted.harness_session);
                self.deleted(world, *deleted);
            }
            (Wait::Answer { ask, conn }, Reply::Rpc(result)) => {
                self.asked(world, ask, conn, result);
            }
            (Wait::Tied { number }, Reply::Rpc(result)) => {
                self.tied_answered(world, number, result);
            }
            (Wait::Written, Reply::Store(StoreAnswer::Done)) => {}
            (Wait::Folder { from, then }, Reply::Read(ReadAnswer::Folder(read))) => {
                self.foldered(world, from, then, read);
            }
            (Wait::Settled { id }, Reply::Read(ReadAnswer::Print(print))) => {
                self.printed(&id, None, print);
            }
            (Wait::Settled { id }, Reply::Read(ReadAnswer::Found(found))) => {
                self.found_file(&id, found);
            }
            (Wait::LetGo { id, then }, Reply::Read(ReadAnswer::Print(print))) => {
                self.compared(world, &id, then, print.as_ref());
            }
            (Wait::Checked { id }, Reply::Read(ReadAnswer::Print(print))) => {
                self.checked(world, &id, print);
            }
            (wait, Reply::Rpc(Err(error))) => self.fail_wait(world, wait, error),
            (wait, reply) => {
                world.log(
                    Log::new(Level::Warn, "session.reply_unexpected").with("reply", kind(&reply)),
                );
                self.fail_wait(world, wait, Error::internal_error());
            }
        }
    }

    fn fail_wait(&mut self, world: &mut World, wait: Wait, error: Error) {
        if let Wait::Found { id, work } = wait {
            self.fail_work(world, &id, &work, error);
        } else if let Wait::Checked { id } = wait {
            // A file that could not be printed is not known unchanged.
            self.checked(world, &id, None);
        } else if let Wait::LetGo { id, then } = wait {
            self.compared(world, &id, then, None);
        } else if let Some(from) = caller(&wait) {
            world.answer(from.conn, from.req, Err(error));
        }
    }

    /// The answers of what the sessions pass to a harness for a client (`initial.rs`,
    /// `passed.rs`, `options_of.rs`) taken here; any other handed back for [`Sessions::reply`].
    fn reply_passed(
        &mut self,
        world: &mut World,
        wait: Wait,
        reply: Reply,
    ) -> Option<(Wait, Reply)> {
        match (wait, reply) {
            (Wait::Made(made), Reply::Rpc(Ok(answer))) => {
                let MadeWait {
                    from,
                    harness,
                    cwd,
                    mcp,
                    initial,
                    kind,
                } = *made;
                let making = (from, harness, cwd, mcp, kind);
                Self::apply_initial(world, making, answer, initial);
            }
            (Wait::Initial(initial), Reply::Rpc(result)) => {
                let InitialWait { making, made, rest } = *initial;
                Self::initial_set(world, (making, made, rest), result);
            }
            (Wait::Passed { from }, Reply::Rpc(Ok(answer))) => {
                world.answer(from.conn, from.req, Ok(answer));
            }
            (Wait::Optioned { from, harness, cwd }, Reply::Rpc(Ok(answer))) => {
                self.optioned(world, from, (&harness, &cwd), &answer);
            }
            (Wait::Learned { harness, trial }, Reply::Rpc(result)) => {
                self.learned(world, (&harness, trial), result);
            }
            (Wait::Cleared(left), Reply::Rpc(result)) => {
                self.leftover.cleared(world, *left, result.is_ok());
            }
            (Wait::Spared(spared), Reply::Rpc(result)) => {
                let SparedWait { harness, cwd, mcp } = *spared;
                self.spared(world, (&harness, cwd, mcp), result);
            }
            (Wait::OptionsOf { from, id }, Reply::Store(StoreAnswer::Record(record))) => {
                self.options_of_record(world, from, &id, record);
            }
            (wait, reply) => return Some((wait, reply)),
        }
        None
    }
}
