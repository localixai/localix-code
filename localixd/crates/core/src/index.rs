//! The session list: `session/list` answered from the daemon's memory, kept true by events, never
//! by asking on a clock. Each harness's whole list is read once, the first time a client lists,
//! without holding the answer (the harness is `pending` meanwhile, its sessions then told as
//! `created`); from then on the daemon's own sessions are applied as they change (one it made
//! enters the list at its first turn, `own.rs`), and what a
//! harness does outside the daemon is heard from the folder it keeps its sessions in
//! ([`WatchEvent`]): only the sessions those files name are read again, one read at a time. Every
//! change is numbered and told to each client that may list it (`_ai.localix/sessions/changed`); a
//! client that comes back asks `_ai.localix/sessions/since`.

mod changes;
mod failed;
mod listing;
mod marks;
mod moment;
mod observed;
mod outside;
mod own;
mod reads;
mod rename;
mod rows;
mod serve;
mod tell;

/// Whether a device may list a session: what its updates and questions reach (`sessions`).
pub(crate) use listing::under_folder;
pub(crate) use tell::may_list;
#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    clippy::panic,
    clippy::unreachable,
    clippy::indexing_slicing,
    reason = "test code: a broken fixture is the test's failure"
)]
mod tests;
mod visit;

use std::collections::{BTreeMap, BTreeSet};

use localixd_contracts::acp::ListSessionsRequest;
use localixd_contracts::ext::sessions::{SessionRenameParams, SessionsSinceParams};
use localixd_contracts::ids::{HarnessId, SessionId};
use localixd_contracts::time::{Now, Timestamp};
use serde_json::Value;

pub use marks::{Mark, Seen, TurnMarks};
pub use moment::valid_timestamp;
pub use observed::OBSERVED_MOST;
pub use own::OWN_WRITES_MS;

use self::changes::Changes;
use self::failed::Failure;
use self::outside::Outside;
use self::reads::Reading;
use self::rows::Rows;
use crate::access::touches::{Touched, Touches};
use crate::input::StoreAnswer;
use crate::io::{ReadAnswer, WatchEvent};
use crate::machine::{self, Caller, HarnessCaller, Machine, Reply};
use crate::route::{Family, Parsed, params};
use crate::{ConnId, HarnessConn, World, harnesses};

/// A client's request of the list.
#[derive(Debug, PartialEq)]
pub enum Call {
    /// `session/list`.
    List(Box<ListSessionsRequest>),
    /// `_ai.localix/sessions/since`.
    Since(Box<SessionsSinceParams>),
    /// `_ai.localix/session/rename`: the person's title for a session.
    Rename(Box<SessionRenameParams>),
}

impl Family for Call {
    fn parse(method: &str, given: Value) -> Parsed<Self> {
        match method {
            "session/list" => Parsed::Mine(params(given).map(|asked| Self::List(Box::new(asked)))),
            "_ai.localix/sessions/since" => {
                Parsed::Mine(params(given).map(|asked| Self::Since(Box::new(asked))))
            }
            rename::RENAME => {
                Parsed::Mine(params(given).map(|asked| Self::Rename(Box::new(asked))))
            }
            _ => Parsed::Other(given),
        }
    }

    fn method(&self) -> &'static str {
        match self {
            Self::List(_) => "session/list",
            Self::Since(_) => "_ai.localix/sessions/since",
            Self::Rename(_) => rename::RENAME,
        }
    }
}

/// What the list waits for: a harness's page, or the store's records of a page's new sessions
/// (one read at a time per harness, so the harness names the read); or the store, for a rename.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Waiting {
    /// A session file's new lines (`observed.rs`): its harness and its name in the folder.
    Lines(HarnessId, String),
    /// A page of the harness's `session/list`.
    Page(HarnessId),
    /// The store's records of the page's sessions met for the first time.
    Records(HarnessId),
    /// The last activity timestamps of a page's sessions, read from their files' tails.
    Times(HarnessId),
    /// The record of a session to rename.
    Renaming {
        /// Who asked.
        from: Caller,
        /// The session.
        id: SessionId,
        /// Its new title.
        title: String,
    },
    /// The store kept a session's new title.
    Renamed {
        /// Who asked.
        from: Caller,
        /// The session.
        id: SessionId,
        /// Its new title.
        title: String,
    },
}

/// What the list keeps due: nothing. No moment of quiet says an outside turn ended (E5); its
/// harness's marks in its files do (`observed.rs`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Due {}

/// What the list tells the other machines.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Event {
    /// A session the sessions made is held by the index: raised for every
    /// `sessions::Event::Created`, in the same input, whoever hears (the sessions answer
    /// `session/new` on it). The session enters the list, its `created` told, at its first turn.
    Listed(SessionId),
    /// A session's new title is in the list, its `updated` told to every client that may list
    /// it: raised for every `sessions::Event::Titled`, in the same input, whoever hears.
    Retitled(SessionId),
    /// A person gave a session a title (`_ai.localix/session/rename`), kept by the store and told
    /// to the list: the session's watchers hear it next.
    Renamed {
        /// The session.
        session: SessionId,
        /// The title.
        title: String,
    },
}

/// The list's machine.
#[derive(Debug, Default)]
pub struct Index {
    rows: Rows,
    changes: Option<Changes>,
    reads: BTreeMap<HarnessId, Reading>,
    outside: BTreeMap<SessionId, Outside>,
    /// Each harness's turn marks, from its definition (`Boot::rules`).
    marks: BTreeMap<HarnessId, TurnMarks>,
    /// The session files followed by those marks, by harness and name (`observed.rs`).
    observed: BTreeMap<(HarnessId, String), observed::Observed>,
    /// The harnesses whose sessions folder is followed.
    followed: BTreeSet<HarnessId>,
    /// The sessions the daemon made or opened: a whole read never drops one.
    live: BTreeSet<SessionId>,
    /// Sessions the daemon made that have had no turn yet, kept out of the list: neither listed,
    /// told nor given by `since` until their first turn begins (`own.rs`). A harness keeps
    /// nothing of a session never prompted, so one made and left must not fill a person's list.
    unturned: BTreeMap<SessionId, rows::Row>,
    /// Sessions whose files are the daemon's own to write now: while a turn runs (`None`), or
    /// until a moment after it ended.
    own: BTreeMap<SessionId, Option<Now>>,
    /// The turn of each of the daemon's own sessions, as its last edge said it.
    turns: BTreeMap<SessionId, Turn>,
    /// The harnesses no read asks while they are launched the same way, and why: one that did
    /// not start (until it runs), one that has no `session/list` (`failed.rs`).
    stuck: BTreeMap<HarnessId, failed::Stuck>,
    /// The folder harnesses learn in (`Boot::learn_in`): the daemon's own, nobody's (S2), so a
    /// harness's session there is never listed.
    learning: Option<String>,
}

/// A live session's turn as a list shows it, and since when.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Turn {
    shown: crate::sessions::Shown,
    since: Option<Timestamp>,
}

/// The moment of this step as the wire writes it.
fn stamp(world: &World) -> String {
    world
        .wall()
        .map_or_else(|| "9999-12-31T23:59:59.999Z".to_owned(), String::from)
}

impl Index {
    /// An index that never lists a harness's session in `learning`, the folder harnesses learn
    /// in (none: every folder is a person's).
    pub(crate) fn hiding(learning: Option<String>) -> Self {
        Self {
            learning,
            ..Self::default()
        }
    }

    /// An index that reads outside turns in the files of each harness whose `rules` give marks.
    pub(crate) fn marking(mut self, rules: &BTreeMap<HarnessId, crate::sessions::Rules>) -> Self {
        self.marks = (rules.iter())
            .filter_map(|(harness, rules)| Some((harness.clone(), rules.turns.clone()?)))
            .collect();
        self
    }

    /// How many sessions the list holds.
    #[must_use]
    pub fn len(&self) -> usize {
        self.rows.len()
    }

    /// Whether it holds none.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.rows.len() == 0
    }

    /// The list's numbered changes, made with the run's epoch on first use.
    fn changes(&mut self, world: &mut World) -> &mut Changes {
        self.changes.get_or_insert_with(|| {
            let (high, low) = (world.random(), world.random());
            Changes::new(crate::sessions::epoch_of(high, low))
        })
    }

    /// What a watch of a harness's sessions folder reported (`Input::Watch`).
    pub(crate) fn watched(&mut self, world: &mut World, event: WatchEvent) {
        match event {
            WatchEvent::Names { harness, names } => self.heard(world, &harness, names),
            WatchEvent::Files(_) | WatchEvent::Install { .. } => {}
        }
    }

    /// A client may now hear the list: each harness's sessions folder is followed from now on, and
    /// what outside writes left to read of a harness read before is read now. Nothing is read for
    /// this alone: a harness is first read when a client lists.
    fn listening(&mut self, world: &mut World) {
        let runnable: Vec<HarnessId> = world
            .pool()
            .entries()
            .iter()
            .filter(|entry| entry.launch.is_some())
            .map(|entry| entry.summary.id.clone())
            .collect();
        for harness in &runnable {
            self.follow(world, harness);
        }
        self.flush(world);
    }
}

impl Machine for Index {
    type Call = Call;
    type Note = machine::Unfilled;
    type HarnessCall = machine::Unfilled;
    type HarnessNote = machine::Unfilled;
    type Waiting = Waiting;
    type Due = Due;

    fn call(&mut self, world: &mut World, from: Caller, call: Call) {
        match call {
            Call::List(asked) => self.list(world, from, &asked),
            Call::Since(asked) => self.since(world, from, &asked),
            Call::Rename(asked) => Self::rename(world, from, &asked),
        }
    }

    fn note(&mut self, _world: &mut World, _conn: ConnId, _note: Self::Note) {}

    fn harness_call(&mut self, _world: &mut World, _from: HarnessCaller, _call: Self::HarnessCall) {
    }

    fn harness_note(&mut self, _world: &mut World, _conn: HarnessConn, _note: Self::HarnessNote) {}

    fn answered(&mut self, world: &mut World, waiting: Waiting, reply: Reply) {
        match (waiting, reply) {
            (Waiting::Renaming { from, id, title }, Reply::Store(answer)) => {
                Self::rename_found(world, (from, id, title), answer);
            }
            (Waiting::Renamed { from, id, title }, Reply::Store(answer)) => {
                self.renamed(world, (from, id, title), &answer);
            }
            (Waiting::Renaming { from, .. } | Waiting::Renamed { from, .. }, _) => {
                world.answer(
                    from.conn,
                    from.req,
                    Err(localixd_contracts::acp::Error::internal_error()),
                );
            }
            (Waiting::Lines(harness, name), Reply::Read(ReadAnswer::Lines(lines))) => {
                self.lines_read(world, (harness, name), lines);
            }
            (Waiting::Lines(harness, name), _) => self.lines_read(world, (harness, name), None),
            (Waiting::Page(harness), Reply::Rpc(Ok(page))) => self.paged(world, &harness, page),
            (Waiting::Records(harness), Reply::Store(StoreAnswer::Records(records))) => {
                self.records_ready(world, &harness, records);
            }
            (Waiting::Times(harness), Reply::Read(ReadAnswer::SessionTimes(times))) => {
                self.times_ready(world, &harness, &times);
            }
            (Waiting::Times(harness), _) => {
                self.times_ready(world, &harness, &BTreeMap::new());
            }
            (Waiting::Page(harness) | Waiting::Records(harness), reply) => {
                let failure = match reply {
                    Reply::Rpc(Err(error)) => {
                        if i32::from(error.code) == failed::METHOD_NOT_FOUND {
                            self.no_list(world, &harness);
                        }
                        Failure::of_error(&harness, &error)
                    }
                    Reply::Store(StoreAnswer::Failed(why)) => {
                        Failure::internal(&harness, "the store did not answer", why)
                    }
                    Reply::Rpc(Ok(_)) | Reply::Store(_) | Reply::Read(_) | Reply::Git(_) => {
                        let why = "an answer of another kind".to_owned();
                        Failure::internal(&harness, &why, why.clone())
                    }
                };
                self.failed(world, &harness, failure);
            }
        }
    }

    fn due(&mut self, _world: &mut World, due: Due) {
        match due {}
    }

    fn event(&mut self, world: &mut World, event: &machine::Event) {
        match event {
            machine::Event::Sessions(event) => self.own_event(world, event),
            machine::Event::Peer(_) => self.listening(world),
            // A harness found by a check has its sessions folder followed at once, while a
            // client listens (else the next `initialize` follows it).
            machine::Event::Pool(harnesses::Event::Checked) => {
                if world.peers().iter().any(|(_, peer)| peer.initialized()) {
                    self.listening(world);
                }
            }
            machine::Event::Pool(harnesses::Event::NotStarted(harness)) => {
                self.not_started(world, harness);
            }
            machine::Event::Pool(harnesses::Event::Ready(harness)) => self.started(harness),
            machine::Event::Pool(
                harnesses::Event::Ended(_)
                | harnesses::Event::Unsupported(_)
                | harnesses::Event::SignIn(_)
                | harnesses::Event::Removed(_),
            )
            | machine::Event::Index(_)
            | machine::Event::Access(_)
            | machine::Event::Auth(_)
            | machine::Event::Projects(_) => {}
        }
    }

    fn closed(&mut self, _world: &mut World, _conn: ConnId) {}
}

/// The index's calls name no session or folder the gate checks: a listing is filtered to what
/// the device may read by the index itself, and a list's folder is checked where it is read.
impl Touches for Call {
    fn touches(&self) -> Touched<'_> {
        match self {
            Self::List(_) | Self::Since(_) => Touched::NOTHING,
            Self::Rename(asked) => Touched::session(asked.session_id.as_str()),
        }
    }
}
