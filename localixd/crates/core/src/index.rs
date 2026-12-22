//! The session list: `session/list` answered from the daemon's memory, kept true by events, never
//! by asking on a clock. It holds only the sessions the daemon made (LXD-051): seeded from the
//! store at boot, then applied as they change (one made enters the list at its first turn,
//! `own.rs`). No harness's own list is read and no harness's folder is followed. Every change is
//! numbered and told to each client that may list it (`_ai.localix/sessions/changed`); a client
//! that comes back asks `_ai.localix/sessions/since`.

mod changes;
mod listing;
mod moment;
mod own;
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

use std::collections::{BTreeMap, BTreeSet};

use localixd_contracts::acp::ListSessionsRequest;
use localixd_contracts::ext::sessions::{SessionRenameParams, SessionsSinceParams};
use localixd_contracts::ids::SessionId;
use localixd_contracts::time::Timestamp;
use serde_json::Value;

pub use moment::valid_timestamp;

use self::changes::Changes;
use self::rows::Rows;
use crate::access::touches::{Touched, Touches};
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
    /// The store kept something the list shows of a session (`StoreCall::Mark`): nothing waits on
    /// it, and a failure leaves the list as it is until the daemon starts again.
    Marked,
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

/// What the list keeps due: nothing (E5).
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
    /// The sessions the daemon made or opened: a whole read never drops one.
    live: BTreeSet<SessionId>,
    /// Sessions the daemon made that have had no turn yet, kept out of the list: neither listed,
    /// told nor given by `since` until their first turn begins (`own.rs`). A harness keeps
    /// nothing of a session never prompted, so one made and left must not fill a person's list.
    unturned: BTreeMap<SessionId, rows::Row>,
    /// The turn of each of the daemon's own sessions, as its last edge said it.
    turns: BTreeMap<SessionId, Turn>,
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
    /// An index holding the list the store keeps (`Boot::listed`): each session shown at its last
    /// message, ordered by when the person last wrote in it.
    pub(crate) fn seeded(mut self, listed: &[localixd_contracts::store::SessionRecord]) -> Self {
        for record in listed {
            self.rows.put(rows::Row::of_record(record));
        }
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
            (Waiting::Marked, _) => {}
        }
    }

    fn due(&mut self, _world: &mut World, due: Due) {
        match due {}
    }

    fn event(&mut self, world: &mut World, event: &machine::Event) {
        match event {
            machine::Event::Sessions(event) => self.own_event(world, event),
            machine::Event::Peer(_)
            | machine::Event::Pool(
                harnesses::Event::Checked
                | harnesses::Event::Looked
                | harnesses::Event::NotStarted(_)
                | harnesses::Event::Ready(_)
                | harnesses::Event::Ended(_)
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
