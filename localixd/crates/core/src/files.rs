//! A folder's files: the `_ai.localix/files/*` methods. A call's root is read first as the machine
//! has it, a real folder by its real path (S2, as access decided on it; `ReadCall::Folder`), then
//! the call is made there by the shell (`ReadCall::Files`) and its answer or refusal said in ACP's
//! codes (`said.rs`). One write of a file at a time: a write waits for the one before it, so a
//! check of `base` and its rename never interleave. Watching is following a root's changes
//! (`watches.rs`).

mod call;
pub(crate) mod said;
#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    clippy::panic,
    clippy::indexing_slicing,
    reason = "test code: a broken fixture is the test's failure"
)]
mod tests;
mod watches;

pub(crate) use watches::may_read;

use std::collections::{BTreeMap, VecDeque};

use localixd_contracts::acp::Error;
use localixd_contracts::ext::files::FilesChanged;
use serde_json::Value;

pub(crate) use call::given;
pub use call::{Call, Then};

use self::watches::Watches;
use crate::io::{FilesCall, FilesDone, FilesOp, ReadAnswer, ReadCall};
use crate::machine::{self, Caller, HarnessCaller, Machine, Reply};
use crate::{ConnId, HarnessConn, World, projects};

/// A file of a root, as writes to it are kept in order.
type FileKey = (String, String);

/// What the files family waits for.
#[derive(Debug, Clone, PartialEq)]
pub enum Waiting {
    /// The root's real path, before the call goes on.
    Root {
        /// Who asked.
        from: Caller,
        /// The root as the call named it.
        root: String,
        /// What the call does then.
        then: Box<Then>,
    },
    /// The shell's answer to the call made.
    Ran {
        /// Who asked.
        from: Caller,
        /// The file a write was to, whose next write goes once this one is over.
        write: Option<FileKey>,
    },
}

/// The files family's machine.
#[derive(Debug, Default)]
pub struct Files {
    watches: Watches,
    /// The files a write is in flight to, each with the writes waiting behind it, in order.
    writing: BTreeMap<FileKey, VecDeque<(Caller, FilesOp)>>,
}

impl Files {
    /// What a followed root's watch said (`Input::Watch(WatchEvent::Files)`).
    pub(crate) fn watched(&mut self, world: &mut World, change: &FilesChanged) {
        self.watches.changed(world, change);
    }

    /// The call made in `root` (a real path); a write waits behind one to the same file.
    fn run(&mut self, world: &mut World, from: Caller, root: String, op: FilesOp) {
        let FilesOp::Write { path, .. } = &op else {
            return send(world, from, root, op, None);
        };
        let key = (root.clone(), path.as_str().to_owned());
        if let Some(queue) = self.writing.get_mut(&key) {
            queue.push_back((from, op));
            return;
        }
        self.writing.insert(key.clone(), VecDeque::new());
        send(world, from, root, op, Some(key));
    }

    /// A write to `key` is over: the next one waiting goes.
    fn next(&mut self, world: &mut World, key: FileKey) {
        let next = self.writing.get_mut(&key).and_then(VecDeque::pop_front);
        let Some((from, op)) = next else {
            self.writing.remove(&key);
            return;
        };
        let root = key.0.clone();
        send(world, from, root, op, Some(key));
    }

    fn rooted(&mut self, world: &mut World, from: Caller, real: String, then: Then) {
        match then {
            Then::Op(op) => self.run(world, from, real, op),
            Then::Watch => {
                if world.peers().get(from.conn).is_some() {
                    self.watches.follow(world, from.conn, &real);
                    world.answer(from.conn, from.req, Ok(empty()));
                }
            }
            Then::Unwatch => {
                self.watches.unfollow(world, from.conn, &real);
                world.answer(from.conn, from.req, Ok(empty()));
            }
        }
    }
}

/// Asks the shell to make the call.
fn send(world: &mut World, from: Caller, root: String, op: FilesOp, write: Option<FileKey>) {
    let call = Box::new(FilesCall { root, op });
    let waiting = machine::Waiting::Files(Waiting::Ran { from, write });
    world.read(ReadCall::Files(call), waiting);
}

/// `{}`, the answer of a call that answers nothing.
fn empty() -> Value {
    Value::Object(serde_json::Map::new())
}

/// An answer of another kind than the one asked for: a bug of ours, or the shell gone.
fn unexpected(reply: &Reply) -> Error {
    match reply {
        Reply::Rpc(Err(error)) => error.clone(),
        Reply::Rpc(Ok(_)) | Reply::Store(_) | Reply::Read(_) | Reply::Git(_) => {
            Error::internal_error().data("an answer of another kind")
        }
    }
}

impl Machine for Files {
    type Call = Call;
    type Note = machine::Unfilled;
    type Waiting = Waiting;
    type Due = machine::Unfilled;
    type HarnessCall = machine::Unfilled;
    type HarnessNote = machine::Unfilled;

    fn call(&mut self, world: &mut World, from: Caller, call: Call) {
        let root = call.root().to_owned();
        let waiting = machine::Waiting::Files(Waiting::Root {
            from,
            root: root.clone(),
            then: Box::new(Then::from(call)),
        });
        world.read(ReadCall::Folder(root), waiting);
    }

    fn note(&mut self, _world: &mut World, _conn: ConnId, _note: machine::Unfilled) {}

    fn harness_call(&mut self, _world: &mut World, _from: HarnessCaller, _: machine::Unfilled) {}

    fn harness_note(&mut self, _world: &mut World, _conn: HarnessConn, _: machine::Unfilled) {}

    fn answered(&mut self, world: &mut World, waiting: Waiting, reply: Reply) {
        match waiting {
            Waiting::Root { from, root, then } => {
                let read = match reply {
                    Reply::Read(ReadAnswer::Folder(read)) => said::work_folder(&root, read),
                    other @ (Reply::Rpc(_) | Reply::Store(_) | Reply::Read(_) | Reply::Git(_)) => {
                        Err(unexpected(&other))
                    }
                };
                match read {
                    Ok(folder) => self.rooted(world, from, folder, *then),
                    Err(error) => world.answer(from.conn, from.req, Err(error)),
                }
            }
            Waiting::Ran { from, write } => {
                let answer = match reply {
                    Reply::Read(ReadAnswer::Files(Ok(done))) => match done {
                        FilesDone::Listed(result) => world.written(&result),
                        FilesDone::Read(result) => world.written(&result),
                        FilesDone::Written(result) => world.written(&result),
                        FilesDone::Found(result) => world.written(&result),
                        FilesDone::Changed => Ok(empty().into()),
                    },
                    Reply::Read(ReadAnswer::Files(Err(failure))) => {
                        Err(said::files_failure(&failure))
                    }
                    other @ (Reply::Rpc(_) | Reply::Store(_) | Reply::Read(_) | Reply::Git(_)) => {
                        Err(unexpected(&other))
                    }
                };
                world.answer_written(from.conn, from.req, answer);
                if let Some(key) = write {
                    self.next(world, key);
                }
            }
        }
    }

    fn due(&mut self, _world: &mut World, _due: machine::Unfilled) {}

    /// A project's root warm or warm no more (`projects.rs`): held or let go.
    fn event(&mut self, world: &mut World, event: &machine::Event) {
        match event {
            machine::Event::Projects(projects::Event::Warmed(root)) => {
                self.watches.hold(world, root);
            }
            machine::Event::Projects(projects::Event::Cooled(root)) => {
                self.watches.release(world, root);
            }
            machine::Event::Pool(_)
            | machine::Event::Sessions(_)
            | machine::Event::Index(_)
            | machine::Event::Access(_)
            | machine::Event::Peer(_)
            | machine::Event::Auth(_) => {}
        }
    }

    fn closed(&mut self, world: &mut World, conn: ConnId) {
        self.watches.left(world, conn);
    }
}
