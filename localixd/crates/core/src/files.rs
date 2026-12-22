//! A folder's files: the `_ai.localix/files/*` methods. A call's root is read first as the machine
//! has it, a real folder by its real path (S2, the one access decided on, else the call is
//! refused; `ReadCall::Folder`), then the call is made there by the shell (`ReadCall::Files`) and its answer or refusal said in ACP's
//! codes (`said.rs`). A change that puts something in a folder waits its turn there (`turns.rs`),
//! in the place it took as it came, before the gate read its folder: nothing the shell checked for
//! it moves before it is made, and one still waiting goes with its device's access. Watching is
//! following a root's changes (`watches.rs`).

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
mod turns;
mod watches;

pub(crate) use watches::may_read;

use std::collections::{BTreeMap, BTreeSet};
use std::time::Duration;

use localixd_contracts::access::{AskTarget, Capability, Decision, DeviceGrant, RefusalReason};
use localixd_contracts::acp::Error;
use localixd_contracts::ext::files::{CHANGE_LATE, FilesChanged};
use localixd_contracts::ids::DeviceId;
use serde_json::Value;

pub use call::{Call, Then};
pub(crate) use call::{given, real_root};
pub use turns::Turn;

use self::turns::Turns;
use self::watches::Watches;
use crate::access::{refusal, refused};
use crate::io::{FilesCall, FilesDone, FilesFailure, FilesOp, ReadAnswer, ReadCall};
use crate::machine::{self, Caller, HarnessCaller, Machine, Reply};
use crate::{ConnId, HarnessConn, Peer, World, access, projects};

/// How long a change may wait for those before it, and then run, before its request is answered
/// as failed. A change is not given up on as quickly as a read (2 s): a write of megabytes to a
/// slow disk is no fault. Past this the disk is taken as hung: the shell stops the change where it
/// can, and the next one in its folder waits until it has ended.
pub const CHANGE_DEADLINE: Duration = Duration::from_secs(60);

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
        /// The turn of a change that puts something in the root: the next goes once it is over.
        turn: Option<Turn>,
    },
}

/// What is due.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Due {
    /// The change of this number waited, or ran, as long as it may ([`CHANGE_DEADLINE`]).
    Change(u64),
}

/// A change that waits its turn.
#[derive(Debug)]
struct Queued {
    from: Caller,
    /// The device that asked: the change goes with its access, whether or not it is still here.
    device: DeviceId,
    op: FilesOp,
}

/// The files family's machine.
#[derive(Debug, Default)]
pub struct Files {
    watches: Watches,
    turns: Turns<Queued>,
    /// The changes running whose request is not answered yet, by number.
    running: BTreeMap<u64, Caller>,
}

impl Files {
    /// What a followed root's watch said (`Input::Watch(WatchEvent::Files)`).
    pub(crate) fn watched(&mut self, world: &mut World, change: &FilesChanged) {
        self.watches.changed(world, change);
    }

    /// The grants changed (`access.toml`): a change waiting whose device is let in no more, or may
    /// no longer write in that root, is refused and never made (S1). Those running end as they
    /// will, and the others keep their order.
    pub(crate) fn regranted(&mut self, world: &mut World, grants: &[DeviceGrant]) {
        let refused: Vec<(u64, Error)> = (self.turns.waiting())
            .filter_map(|(number, root, queued)| {
                let grant = grants.iter().find(|grant| grant.device == queued.device);
                Some((number, may_change(grant, root).err()?))
            })
            .collect();
        let mut roots = BTreeSet::new();
        for (number, error) in refused {
            roots.extend(self.forgo(world, number, error));
        }
        for root in roots {
            self.next(world, &root);
        }
    }

    /// The call made in `root` (a real path); a change that puts something there waits its turn.
    /// A change is made only for a device still here that may make it now: its grant may have
    /// changed while the root was read.
    fn run(&mut self, world: &mut World, from: Caller, root: String, op: FilesOp) {
        if !op.changes() {
            return send(world, from, root, op, None);
        }
        let grant = world.peers().get(from.conn).map(Peer::grant);
        if let Err(error) = may_change(grant, &root) {
            return self.refused(world, from, error);
        }
        let device = grant.map(|grant| grant.device.clone());
        let Some(device) = device.filter(|_| op.puts()) else {
            return send(world, from, root, op, None);
        };
        let number = (self.turns).ask(from, &root, Queued { from, device, op });
        arm(world, number);
        self.next_of(world, from.conn);
    }

    /// The gate holds `call` until its folder is read: a change that puts something there takes
    /// its place now, as those sent after it may be read first.
    pub(crate) fn arrived(&mut self, from: Caller, call: &Call) {
        if call.puts() {
            self.turns.arrive(from);
        }
    }

    /// The call `from` is answered `error` and never made: a place it took is given back.
    pub(crate) fn refused(&mut self, world: &mut World, from: Caller, error: Error) {
        world.answer(from.conn, from.req, Err(error));
        self.give_back(world, from);
    }

    /// A place the call `from` took is given back; those it held go where nothing else does.
    fn give_back(&mut self, world: &mut World, from: Caller) {
        if self.turns.leave(from) {
            self.next_of(world, from.conn);
        }
    }

    /// The changes whose turn it is in `root`, or in a root that overlaps it, go.
    fn next(&mut self, world: &mut World, root: &str) {
        let going = self.turns.next(root);
        self.go(world, going);
    }

    /// The changes that waited for a folder of `conn` to be read, and whose turn it is, go.
    fn next_of(&mut self, world: &mut World, conn: ConnId) {
        let going = self.turns.next_of(conn);
        self.go(world, going);
    }

    fn go(&mut self, world: &mut World, going: Vec<(Turn, Queued)>) {
        for (turn, Queued { from, op, .. }) in going {
            arm(world, turn.number);
            self.running.insert(turn.number, from);
            send(world, from, turn.root.clone(), op, Some(turn));
        }
    }

    /// The change `number` waits no more: its request is answered `error`, and its root given
    /// back, where those behind it may go now.
    fn forgo(&mut self, world: &mut World, number: u64, error: Error) -> Option<String> {
        let (root, Queued { from, .. }) = self.turns.forget(number)?;
        world.disarm(&machine::Due::Files(Due::Change(number)));
        world.answer(from.conn, from.req, Err(error));
        Some(root)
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

/// Whether the device of `grant` may change files in `root` now, its yes from the owner had
/// already where one is asked; none is a device let in no more, or gone.
fn may_change(grant: Option<&DeviceGrant>, root: &str) -> Result<(), Error> {
    let Some(grant) = grant else {
        return Err(refusal(RefusalReason::Revoked, None));
    };
    let target = AskTarget {
        folder: Some(root.to_owned()),
        harness: None,
    };
    if grant.decide(Capability::FilesWrite, &target) == Decision::Deny {
        return Err(refused(Capability::FilesWrite));
    }
    Ok(())
}

/// The change `number` may wait, or run, for [`CHANGE_DEADLINE`] from now.
fn arm(world: &mut World, number: u64) {
    let due = machine::Due::Files(Due::Change(number));
    world.arm(world.now().after(CHANGE_DEADLINE), due);
}

/// The machine's failure of a change, as a client is told it.
fn failed(words: &str) -> Error {
    said::files_failure(&FilesFailure::Failed(words.to_owned()))
}

/// Asks the shell to make the call.
fn send(world: &mut World, from: Caller, root: String, op: FilesOp, turn: Option<Turn>) {
    let call = Box::new(FilesCall { root, op });
    let waiting = machine::Waiting::Files(Waiting::Ran { from, turn });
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
    type Due = Due;
    type HarnessCall = machine::Unfilled;
    type HarnessNote = machine::Unfilled;

    fn call(&mut self, world: &mut World, from: Caller, call: Call) {
        // Let through at once, or by the owner's yes, it has no place yet.
        self.arrived(from, &call);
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
                    // To stop following is let through by no folder: what is there now is enough.
                    Reply::Read(ReadAnswer::Folder(read)) if *then == Then::Unwatch => {
                        said::work_folder(&root, read)
                    }
                    Reply::Read(ReadAnswer::Folder(read)) => said::same_folder(&root, read),
                    other @ (Reply::Rpc(_) | Reply::Store(_) | Reply::Read(_) | Reply::Git(_)) => {
                        Err(unexpected(&other))
                    }
                };
                match read {
                    Ok(folder) => self.rooted(world, from, folder, *then),
                    Err(error) => self.refused(world, from, error),
                }
            }
            Waiting::Ran { from, turn } => {
                // One answered at its due moment already is only over now.
                let answered =
                    (turn.as_ref()).is_some_and(|turn| self.running.remove(&turn.number).is_none());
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
                if !answered {
                    world.answer_written(from.conn, from.req, answer);
                }
                if let Some(Turn { number, root }) = turn {
                    world.disarm(&machine::Due::Files(Due::Change(number)));
                    self.turns.ended(&root);
                    self.next(world, &root);
                }
            }
        }
    }

    /// A change waited or ran too long: its request is answered as failed. One that waited is
    /// never made; one that runs keeps its root until the shell says it has ended.
    fn due(&mut self, world: &mut World, due: Due) {
        let Due::Change(number) = due;
        if let Some(from) = self.running.remove(&number) {
            let error = failed(CHANGE_LATE);
            return world.answer(from.conn, from.req, Err(error));
        }
        let error = failed("an earlier change in this folder has not ended");
        if let Some(root) = self.forgo(world, number, error) {
            self.next(world, &root);
        }
    }

    /// A project's root warm or warm no more (`projects.rs`): held or let go. A call the owner is
    /// asked about (`access`) may wait long: it holds none sent after it.
    fn event(&mut self, world: &mut World, event: &machine::Event) {
        match event {
            machine::Event::Projects(projects::Event::Warmed(root)) => {
                self.watches.hold(world, root);
            }
            machine::Event::Projects(projects::Event::Cooled(root)) => {
                self.watches.release(world, root);
            }
            machine::Event::Access(access::Event::Asked(from)) => {
                self.give_back(world, *from);
            }
            machine::Event::Access(access::Event::Released { .. })
            | machine::Event::Pool(_)
            | machine::Event::Sessions(_)
            | machine::Event::Index(_)
            | machine::Event::Peer(_)
            | machine::Event::Auth(_) => {}
        }
    }

    fn closed(&mut self, world: &mut World, conn: ConnId) {
        self.watches.left(world, conn);
        self.turns.left(conn);
        self.next_of(world, conn);
    }
}
