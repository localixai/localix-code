//! The person's work (`_ai.localix/work/*`, D5): tasks kept for every client of the machine,
//! each in a project known by an id of its own apart from the recent list, with or without a
//! chat. Read whole from the store at boot ([`Core::with_work`](crate::Core::with_work)); what
//! a client reads is only what the store kept (`book.rs`); changes are written one at a time
//! with their receipts (`change.rs`), numbered once kept (`log.rs`) so a client that comes back
//! asks `work/since` for what it missed.
//!
//! Access is the project root's (S1): `sessions.read` to list, read or be told of a task,
//! `sessions.start` to make one (the gate checks the folder named; the root found for it is
//! checked again here), `sessions.configure` to change one (checked here, as only the task knows
//! its root). A task the device may not read is answered as one that does not exist, so its
//! title is never shown; a task's chat is shown only to a device that may list that chat's
//! harness there. A grant that says `ask` counts as no here: the work family asks no one yet.

mod asked;
mod board;
mod book;
mod change;
mod chat;
mod export;
mod limit;
mod links;
mod log;
mod order;
mod read;
mod receipt;

use std::collections::VecDeque;

use localixd_contracts::access::{Capability, DeviceGrant};
use localixd_contracts::ext::work::{
    WorkCreateParams, WorkDeleteParams, WorkExportParams, WorkGetParams, WorkLimitParams,
    WorkListParams, WorkSinceParams, WorkUpdateParams,
};
use localixd_contracts::ids::TerminalId;
use localixd_contracts::store::WorkKept;
use serde_json::Value;

use self::asked::Change;
use self::book::Book;
use self::change::invalid;
use crate::access::touches::{Touched, Touches};
use crate::files::given;
use crate::input::StoreAnswer;
use crate::io::{ReadAnswer, ReadCall};
use crate::machine::{self, Caller, HarnessCaller, Machine, Reply};
use crate::route::{Family, Parsed, params};
use crate::{ConnId, HarnessConn, World};

pub use crate::numbered::CHANGES_KEPT;
pub use change::{Kept, QUEUE_MAX};

/// A client's request of the work.
#[derive(Debug, PartialEq)]
pub enum Call {
    /// `_ai.localix/work/list`.
    List(WorkListParams),
    /// `_ai.localix/work/get`.
    Get(WorkGetParams),
    /// `_ai.localix/work/since`.
    Since(WorkSinceParams),
    /// `_ai.localix/work/create`, boxed: its params are a large part of a request.
    Create(Box<WorkCreateParams>),
    /// `_ai.localix/work/update`, boxed: its params are a large part of a request.
    Update(Box<WorkUpdateParams>),
    /// `_ai.localix/work/delete`.
    Delete(WorkDeleteParams),
    /// `_ai.localix/work/export`.
    Export(WorkExportParams),
    /// `_ai.localix/work/limit`.
    Limit(WorkLimitParams),
}

impl Family for Call {
    fn parse(method: &str, given: Value) -> Parsed<Self> {
        let given = self::given(given);
        Parsed::Mine(match method {
            "_ai.localix/work/list" => params(given).map(Self::List),
            "_ai.localix/work/get" => params(given).map(Self::Get),
            "_ai.localix/work/since" => params(given).map(Self::Since),
            "_ai.localix/work/create" => params(given).map(|asked| Self::Create(Box::new(asked))),
            "_ai.localix/work/update" => params(given).map(|asked| Self::Update(Box::new(asked))),
            "_ai.localix/work/delete" => params(given).map(Self::Delete),
            "_ai.localix/work/export" => params(given).map(Self::Export),
            "_ai.localix/work/limit" => params(given).map(Self::Limit),
            _ => return Parsed::Other(given),
        })
    }

    fn method(&self) -> &'static str {
        match self {
            Self::List(_) => "_ai.localix/work/list",
            Self::Get(_) => "_ai.localix/work/get",
            Self::Since(_) => "_ai.localix/work/since",
            Self::Create(_) => "_ai.localix/work/create",
            Self::Update(_) => "_ai.localix/work/update",
            Self::Delete(_) => "_ai.localix/work/delete",
            Self::Export(_) => "_ai.localix/work/export",
            Self::Limit(_) => "_ai.localix/work/limit",
        }
    }
}

/// A create names the folder its task goes in, for the gate's `sessions.start`; the rest name a
/// project, a task or a cursor, whose roots only the family knows, and are decided here.
impl Touches for Call {
    fn touches(&self) -> Touched<'_> {
        match self {
            Self::Create(asked) => Touched::root(asked.root.as_str()),
            Self::List(_)
            | Self::Get(_)
            | Self::Since(_)
            | Self::Update(_)
            | Self::Delete(_)
            | Self::Export(_)
            | Self::Limit(_) => Touched::NOTHING,
        }
    }
}

/// What the work waits for.
#[derive(Debug, Clone, PartialEq)]
pub enum Waiting {
    /// The shell finding the project root of a folder a call named.
    Root {
        /// The caller to answer.
        from: Caller,
        /// What the call goes on to do with the root.
        then: Box<Then>,
    },
    /// The store saying which session a task's chat is: its harness and folder.
    Chat {
        /// The caller to answer.
        from: Caller,
        /// The change that names it.
        then: Box<ChatFor>,
    },
    /// The store keeping a write.
    Kept(Box<Kept>),
}

/// What a call does once its folder's root is found.
#[derive(Debug, Clone, PartialEq)]
pub enum Then {
    /// A page of the project's tasks.
    List(WorkListParams),
    /// A task made in it.
    Create(WorkCreateParams),
    /// Its project's export.
    Export(WorkExportParams),
    /// Its project's limit set.
    Limit(WorkLimitParams),
}

/// An update, with the terminals it links that its connection may reach: each one's folder, as
/// the terminals family said it (a terminal is known there only).
#[derive(Debug, Clone, PartialEq)]
pub struct Updated {
    /// The update.
    pub asked: WorkUpdateParams,
    /// Each terminal it adds that is open and reachable, with the folder it was opened in.
    pub terminals: Vec<(TerminalId, String)>,
}

impl Call {
    /// The terminals an update adds as links: what the terminals family is asked of.
    #[must_use]
    pub fn terminals(&self) -> Vec<TerminalId> {
        let Self::Update(asked) = self else {
            return Vec::new();
        };
        (asked.add_resources.iter().flatten())
            .filter_map(|link| match link {
                localixd_contracts::ext::work::WorkResource::Terminal { terminal_id } => {
                    Some(terminal_id.clone())
                }
                localixd_contracts::ext::work::WorkResource::File { .. }
                | localixd_contracts::ext::work::WorkResource::GitBranch { .. } => None,
            })
            .collect()
    }
}

/// A change that names a chat, waiting for the store's record of it.
#[derive(Debug, Clone, PartialEq)]
pub enum ChatFor {
    /// A task made in `root` with it.
    Create {
        /// The project root the task goes in.
        root: String,
        /// The create.
        asked: WorkCreateParams,
    },
    /// A task given it.
    Update(Updated),
}

/// Whether a device may read what is in `root` (`sessions.read`).
pub(crate) fn reads(grant: &DeviceGrant, root: &str) -> bool {
    may(grant, Capability::SessionsRead, root)
}

/// Whether `grant` allows `capability` on `root`; an `ask` is no.
fn may(grant: &DeviceGrant, capability: Capability, root: &str) -> bool {
    crate::access::allows(grant, capability, Some(root), None)
}

/// The person's work.
#[derive(Debug, Default)]
pub struct Work {
    book: Book,
    /// Whether a write is on its way to the store.
    writing: bool,
    /// The changes waiting for it, oldest first, at most [`QUEUE_MAX`].
    queue: VecDeque<(Caller, Change)>,
    /// The numbered changes, made with the run's epoch on first use.
    log: Option<log::Log>,
    /// The grants as last given, to number a change of them.
    grants: Option<Vec<DeviceGrant>>,
}

impl Work {
    /// The work over what the store kept.
    #[must_use]
    pub fn new(kept: WorkKept) -> Self {
        Self {
            book: Book::new(kept),
            ..Self::default()
        }
    }

    /// The numbered changes.
    fn log(&mut self, world: &mut World) -> &mut log::Log {
        self.log.get_or_insert_with(|| {
            let (high, low) = (world.random(), world.random());
            log::Log::new(crate::sessions::epoch_of(high, low))
        })
    }

    /// New grants: when they differ from the last, every cursor before them is lost, so no
    /// client keeps a task its device may no longer read (S1).
    pub(crate) fn regranted(&mut self, world: &mut World, grants: &[DeviceGrant]) {
        if self.grants.as_deref() == Some(grants) {
            return;
        }
        self.grants = Some(grants.to_vec());
        self.log(world).grants();
    }

    /// A call, with the terminals an update links that its connection may reach and where each
    /// was opened (`Call::terminals`, asked of the terminals family by the core).
    pub(crate) fn call_named(
        &mut self,
        world: &mut World,
        from: Caller,
        call: Call,
        terminals: Vec<(TerminalId, String)>,
    ) {
        match call {
            Call::List(asked) => match (&asked.project_id, &asked.root) {
                (Some(project), None) => self.list(world, from, &project.clone(), &asked),
                (None, Some(root)) => {
                    let read = ReadCall::Project(root.as_str().to_owned());
                    let then = Box::new(Then::List(asked));
                    world.read(read, machine::Waiting::Work(Waiting::Root { from, then }));
                }
                _ => {
                    let error = invalid("name projectId or root, one of them");
                    world.answer(from.conn, from.req, Err(error));
                }
            },
            Call::Get(asked) => self.get(world, from, &asked.work_id),
            Call::Since(asked) => self.since(world, from, &asked),
            Call::Create(asked) => {
                let read = ReadCall::Project(asked.root.as_str().to_owned());
                let then = Box::new(Then::Create(*asked));
                world.read(read, machine::Waiting::Work(Waiting::Root { from, then }));
            }
            Call::Update(asked) => {
                let session = asked
                    .session_id
                    .clone()
                    .filter(|_| asked.detach_chat.is_none());
                let asked = Updated {
                    asked: *asked,
                    terminals,
                };
                match session {
                    Some(session) => {
                        let then = Box::new(ChatFor::Update(asked));
                        let waiting = machine::Waiting::Work(Waiting::Chat { from, then });
                        world.store(crate::effect::StoreCall::Get(session), waiting);
                    }
                    None => self.submit(world, from, Change::Update { asked, chat: None }),
                }
            }
            Call::Delete(asked) => self.submit(world, from, Change::Delete(asked)),
            Call::Limit(asked) => match (&asked.project_id, &asked.root) {
                (Some(_), None) => self.submit(world, from, Change::Limit { root: None, asked }),
                (None, Some(root)) => {
                    let read = ReadCall::Project(root.as_str().to_owned());
                    let then = Box::new(Then::Limit(asked));
                    world.read(read, machine::Waiting::Work(Waiting::Root { from, then }));
                }
                _ => {
                    let error = invalid("name projectId or root, one of them");
                    world.answer(from.conn, from.req, Err(error));
                }
            },
            Call::Export(asked) => match (&asked.project_id, &asked.root, &asked.work_id) {
                (Some(project), None, None) => {
                    self.export(world, from, &project.clone(), asked.page.as_deref());
                }
                (None, Some(root), None) => {
                    let read = ReadCall::Project(root.as_str().to_owned());
                    let then = Box::new(Then::Export(asked));
                    world.read(read, machine::Waiting::Work(Waiting::Root { from, then }));
                }
                (None, None, Some(id)) => self.export_one(world, from, id),
                _ => {
                    let error = invalid("name projectId, root or workId, one of them");
                    world.answer(from.conn, from.req, Err(error));
                }
            },
        }
    }
}

impl Machine for Work {
    type Call = Call;
    type Note = machine::Unfilled;
    type Waiting = Waiting;
    type Due = machine::Unfilled;
    type HarnessCall = machine::Unfilled;
    type HarnessNote = machine::Unfilled;

    fn call(&mut self, world: &mut World, from: Caller, call: Call) {
        self.call_named(world, from, call, Vec::new());
    }

    fn note(&mut self, _world: &mut World, _conn: ConnId, _note: machine::Unfilled) {}

    fn harness_call(&mut self, _world: &mut World, _from: HarnessCaller, _: machine::Unfilled) {}

    fn harness_note(&mut self, _world: &mut World, _conn: HarnessConn, _: machine::Unfilled) {}

    fn answered(&mut self, world: &mut World, waiting: Waiting, reply: Reply) {
        match (waiting, reply) {
            (Waiting::Root { from, then }, Reply::Read(ReadAnswer::Project(read))) => {
                self.rooted(world, from, *then, read);
            }
            (Waiting::Chat { from, then }, Reply::Store(StoreAnswer::Record(record))) => {
                self.chat_found(world, from, *then, record);
            }
            (Waiting::Kept(kept), reply) => {
                let done = matches!(reply, Reply::Store(StoreAnswer::Done));
                self.kept(world, *kept, done);
            }
            (Waiting::Root { from, .. } | Waiting::Chat { from, .. }, Reply::Rpc(Err(error))) => {
                world.answer(from.conn, from.req, Err(error));
            }
            (Waiting::Root { from, .. } | Waiting::Chat { from, .. }, _) => {
                world.answer(
                    from.conn,
                    from.req,
                    Err(invalid("an answer of another kind")),
                );
            }
        }
    }

    fn due(&mut self, _world: &mut World, _due: machine::Unfilled) {}

    fn event(&mut self, _world: &mut World, _event: &machine::Event) {}

    fn closed(&mut self, _world: &mut World, _conn: ConnId) {}
}
