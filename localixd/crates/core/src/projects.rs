//! The person's projects: `_ai.localix/projects/list`, `/open`, `/close`, `/pin`, `/forget` and
//! `_ai.localix/projects/changed`, told to every client. One list for the machine (D5: the store
//! keeps it), so every client shows the same recent and pinned projects.
//!
//! Opening a folder asks the shell for its project's root (`ReadCall::Project`: the nearest
//! folder at or above it that holds `.git`, else the folder, by its real path; S2), checks the
//! device may read that root (S1), makes or freshens its record and holds it for the connection.
//! A root held by any connection, on the list and not the person's home is warm: the files family
//! hears [`Event::Warmed`] and follows it, keeping its search listing (`files.rs`), until
//! [`Event::Cooled`] once no connection holds it (closed, gone) or it leaves the list. A folder
//! the daemon made for a client (the browser's chats, [`RootKind::Made`]) is that client's
//! working place, not one of the person's projects: its open is answered and nothing is kept. Warming is
//! events only (E5): no timer, no sweep. A change to the list is written whole to the store and
//! answered, and told, only once kept; a refusal puts the list back. The list's order and bounds
//! are `list.rs`'s; what is said on the wire, `said.rs`'s.

mod list;
mod said;

use std::collections::{BTreeMap, BTreeSet};

use localixd_contracts::access::{Capability, RefusalReason};
use localixd_contracts::acp::Error;
use localixd_contracts::ext::Bare;
use localixd_contracts::ext::projects::{ProjectsPathParams, ProjectsPinParams};
use localixd_contracts::store::ProjectRecord;
use serde_json::{Value, json};

pub use list::{List, PinRefused};

use self::said::{answer_list, answer_made, answer_opened, pin_refused, refused, tell};

use crate::access::refusal;
use crate::access::touches::{Touched, Touches};
use crate::effect::StoreCall;
use crate::files::{given, may_read};
use crate::input::StoreAnswer;
use crate::io::{FolderRead, ProjectRead, ReadAnswer, ReadCall, RootKind};
use crate::machine::{self, Caller, HarnessCaller, Machine, Reply};
use crate::route::{Family, Parsed, params};
use crate::{ConnId, HarnessConn, Level, Log, World};

/// A client's request of the projects.
#[derive(Debug, PartialEq)]
pub enum Call {
    /// `_ai.localix/projects/list`.
    List(Bare),
    /// `_ai.localix/projects/open`.
    Open(ProjectsPathParams),
    /// `_ai.localix/projects/close`.
    Close(ProjectsPathParams),
    /// `_ai.localix/projects/pin`.
    Pin(ProjectsPinParams),
    /// `_ai.localix/projects/forget`.
    Forget(ProjectsPathParams),
}

impl Family for Call {
    fn parse(method: &str, given: Value) -> Parsed<Self> {
        let given = self::given(given);
        Parsed::Mine(match method {
            "_ai.localix/projects/list" => params(given).map(Self::List),
            "_ai.localix/projects/open" => params(given).map(Self::Open),
            "_ai.localix/projects/close" => params(given).map(Self::Close),
            "_ai.localix/projects/pin" => params(given).map(Self::Pin),
            "_ai.localix/projects/forget" => params(given).map(Self::Forget),
            _ => return Parsed::Other(given),
        })
    }

    fn method(&self) -> &'static str {
        match self {
            Self::List(_) => "_ai.localix/projects/list",
            Self::Open(_) => "_ai.localix/projects/open",
            Self::Close(_) => "_ai.localix/projects/close",
            Self::Pin(_) => "_ai.localix/projects/pin",
            Self::Forget(_) => "_ai.localix/projects/forget",
        }
    }
}

/// A project is a folder: opening, pinning and forgetting one touch its root as the files calls
/// do (S1). The list touches nothing (it is filtered); a close only lets go of this connection's
/// hold.
impl Touches for Call {
    fn touches(&self) -> Touched<'_> {
        match self {
            Self::Open(asked) | Self::Forget(asked) => Touched::root(asked.path.as_str()),
            Self::Pin(asked) => Touched::root(asked.path.as_str()),
            Self::List(_) | Self::Close(_) => Touched::NOTHING,
        }
    }
}

/// What a kept change answers.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Answer {
    /// The project of this root (`open`).
    Opened(String),
    /// The list (`pin`, `forget`).
    Listed,
}

/// What the projects wait for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Waiting {
    /// The shell finding the root of a folder opened, as the call named it.
    Root {
        /// The caller to answer.
        from: Caller,
        /// The folder as the call named it.
        asked: String,
    },
    /// The store keeping a change of the list.
    Kept {
        /// The caller to answer.
        from: Caller,
        /// What it is answered.
        answer: Answer,
        /// The list before the change, put back when the store refuses.
        before: Vec<ProjectRecord>,
        /// The list written.
        wrote: Vec<ProjectRecord>,
    },
}

/// What the projects raise for the other families.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Event {
    /// A root became warm: some connection holds it, it is on the list, it is not the home.
    Warmed(String),
    /// A warm root is warm no more.
    Cooled(String),
}

/// The projects, and the roots each connection holds open.
#[derive(Debug, Default)]
pub struct Projects {
    list: List,
    /// The roots each connection holds open; each on the list.
    held: BTreeMap<ConnId, BTreeSet<String>>,
    /// The roots the shell said are the person's home, never warmed.
    homes: BTreeSet<String>,
    /// The roots told warm.
    warm: BTreeSet<String>,
}

impl Projects {
    /// The machine over the projects the store kept.
    #[must_use]
    pub fn new(kept: Vec<ProjectRecord>) -> Self {
        Self {
            list: List::new(kept),
            ..Self::default()
        }
    }

    /// The roots warm now (tests).
    #[must_use]
    pub const fn warm(&self) -> &BTreeSet<String> {
        &self.warm
    }

    /// The root found for a folder opened: checked for the device, recorded, held and written.
    fn rooted(&mut self, world: &mut World, from: Caller, asked: &str, read: ProjectRead) {
        let (root, repo, kind) = match read {
            ProjectRead::Root { path, repo, kind } => (path, repo, kind),
            ProjectRead::Missing => return refused(world, from, asked, FolderRead::Missing),
            ProjectRead::NotAFolder => return refused(world, from, asked, FolderRead::NotAFolder),
        };
        if root != asked && !may_read(world, from.conn, &root) {
            let error = refusal(RefusalReason::NotGranted, Some(Capability::FilesRead));
            return world.answer(from.conn, from.req, Err(error));
        }
        match kind {
            RootKind::Made => return answer_made(world, from, &root, repo),
            RootKind::Home => {
                self.homes.insert(root.clone());
            }
            RootKind::Folder => {
                self.homes.remove(&root);
            }
        }
        let next = self.list.opened(&root, repo, world.wall_millis());
        if world.peers().get(from.conn).is_some() {
            self.held.entry(from.conn).or_default().insert(root.clone());
            // Warmed again on every open: the files family holds a root once, and one whose watch
            // the shell let go to make room is taken up again.
            self.warm.remove(&root);
        }
        self.write(world, from, Answer::Opened(root), next);
    }

    /// A change of the list: taken now, written whole, answered once the store keeps it.
    fn write(&mut self, world: &mut World, from: Caller, answer: Answer, next: Vec<ProjectRecord>) {
        let before = self.list.records().to_vec();
        self.list.set(next.clone());
        self.settle(world);
        let waiting = machine::Waiting::Projects(Waiting::Kept {
            from,
            answer,
            before,
            wrote: next.clone(),
        });
        world.store(StoreCall::SetProjects(next), waiting);
    }

    /// A change of the list a call asks for, unless it changes nothing: then answered at once.
    fn change(&mut self, world: &mut World, from: Caller, next: Vec<ProjectRecord>) {
        if next == self.list.records() {
            return answer_list(world, from, self.list.records());
        }
        self.write(world, from, Answer::Listed, next);
    }

    /// The store's word on a change: kept, the asker is answered and every client told; refused,
    /// the list is as it was (unless another change moved it since) and the asker is answered
    /// `-32603`.
    fn kept(&mut self, world: &mut World, waiting: Waiting, reply: &Reply) {
        let Waiting::Kept {
            from,
            answer,
            before,
            wrote,
        } = waiting
        else {
            return;
        };
        if matches!(reply, Reply::Store(StoreAnswer::Done)) {
            self.prune();
            match answer {
                Answer::Listed => answer_list(world, from, &wrote),
                Answer::Opened(root) => answer_opened(world, from, &wrote, &root),
            }
            tell(world, &wrote);
            return;
        }
        let said = if let Reply::Store(StoreAnswer::Failed(why)) = reply {
            why.clone()
        } else {
            "an answer of another kind".to_owned()
        };
        world.log(Log::new(Level::Warn, "projects.not_kept").with("error", said.as_str()));
        if self.list.records() == wrote {
            self.list.set(before);
            self.settle(world);
        }
        let error = Error::internal_error()
            .data(json!({ "details": "the store did not keep the projects" }));
        world.answer(from.conn, from.req, Err(error));
    }

    /// The holds of roots no longer listed let go, once the store kept the list without them (a
    /// refused change leaves every hold as it was).
    fn prune(&mut self) {
        let list = &self.list;
        for roots in self.held.values_mut() {
            roots.retain(|root| list.holds(root));
        }
        self.held.retain(|_, roots| !roots.is_empty());
    }

    /// The warm roots brought to what the holds and the list say now: a root held, listed and
    /// not the home is warm. [`Event::Warmed`] for each that became warm, [`Event::Cooled`] for
    /// each that is warm no more.
    fn settle(&mut self, world: &mut World) {
        let now: BTreeSet<String> = self
            .held
            .values()
            .flatten()
            .filter(|root| self.list.holds(root) && !self.homes.contains(*root))
            .cloned()
            .collect();
        for root in now.difference(&self.warm) {
            world.emit(machine::Event::Projects(Event::Warmed(root.clone())));
        }
        for root in self.warm.difference(&now) {
            world.emit(machine::Event::Projects(Event::Cooled(root.clone())));
        }
        self.warm = now;
    }
}

impl Machine for Projects {
    type Call = Call;
    type Note = machine::Unfilled;
    type Waiting = Waiting;
    type Due = machine::Unfilled;
    type HarnessCall = machine::Unfilled;
    type HarnessNote = machine::Unfilled;

    fn call(&mut self, world: &mut World, from: Caller, call: Call) {
        match call {
            Call::List(_) => answer_list(world, from, self.list.records()),
            Call::Open(asked) => {
                let asked = asked.path.as_str().to_owned();
                let read = ReadCall::Project(asked.clone());
                world.read(
                    read,
                    machine::Waiting::Projects(Waiting::Root { from, asked }),
                );
            }
            Call::Close(asked) => {
                if let Some(roots) = self.held.get_mut(&from.conn) {
                    roots.remove(asked.path.as_str());
                }
                self.settle(world);
                world.answer(from.conn, from.req, Ok(json!({})));
            }
            Call::Pin(asked) => match self.list.pinned(asked.path.as_str(), asked.pinned) {
                Ok(next) => self.change(world, from, next),
                Err(why) => world.answer(
                    from.conn,
                    from.req,
                    Err(pin_refused(why, asked.path.as_str())),
                ),
            },
            Call::Forget(asked) => {
                let next = self.list.forgotten(asked.path.as_str());
                self.change(world, from, next);
            }
        }
    }

    fn note(&mut self, _world: &mut World, _conn: ConnId, _note: machine::Unfilled) {}

    fn harness_call(&mut self, _world: &mut World, _from: HarnessCaller, _: machine::Unfilled) {}

    fn harness_note(&mut self, _world: &mut World, _conn: HarnessConn, _: machine::Unfilled) {}

    fn answered(&mut self, world: &mut World, waiting: Waiting, reply: Reply) {
        match waiting {
            Waiting::Root { from, asked } => match reply {
                Reply::Read(ReadAnswer::Project(read)) => self.rooted(world, from, &asked, read),
                Reply::Rpc(Err(error)) => world.answer(from.conn, from.req, Err(error)),
                Reply::Rpc(Ok(_)) | Reply::Store(_) | Reply::Read(_) | Reply::Git(_) => {
                    let error = Error::internal_error().data("an answer of another kind");
                    world.answer(from.conn, from.req, Err(error));
                }
            },
            kept @ Waiting::Kept { .. } => self.kept(world, kept, &reply),
        }
    }

    fn due(&mut self, _world: &mut World, _due: machine::Unfilled) {}

    fn event(&mut self, _world: &mut World, _event: &machine::Event) {}

    fn closed(&mut self, world: &mut World, conn: ConnId) {
        if self.held.remove(&conn).is_some() {
            self.settle(world);
        }
    }
}
