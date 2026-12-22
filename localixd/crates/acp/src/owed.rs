//! What each end of a connection still owes the other: the peer's requests the core has not
//! answered ([`Owed`]) and the core's the peer has not ([`Asked`]), each under both its numbers,
//! the wire's and ours. When a client's input ends (ACP's stdio transport, "Shutdown"), the
//! connection answers every request it read (D3) but does not hold the daemon for a turn (D6): a
//! turn's end is owed only to an ACP v1 client, whose `session/prompt` is answered when its turn
//! ends (v2's is answered at once, the turn living in `state_update`). The version is read from
//! the connection's own `initialize` answer as it goes out: the shell negotiated it (D3), this
//! only sees which.

use std::collections::BTreeMap;
use std::time::{SystemTime, UNIX_EPOCH};

use localixd_contracts::acp::Error;
use localixd_contracts::frame::{AskId, ReqId};
use localixd_contracts::json::Json;

use crate::envelope::Id;

/// What a request is, as far as the client's input ending is concerned.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Kind {
    /// `initialize`: its answer says the connection's version.
    Initialize,
    /// `session/prompt`: a turn's end, for a v1 client.
    Prompt,
    /// Anything else, answered within its own bounded wait (S6).
    Other,
}

impl Kind {
    /// The kind of a request by its method.
    fn of(method: &str) -> Self {
        match method {
            "initialize" => Self::Initialize,
            "session/prompt" => Self::Prompt,
            _ => Self::Other,
        }
    }
}

/// The peer's requests not answered yet.
#[derive(Debug, Default)]
pub(crate) struct Owed {
    kept: BTreeMap<ReqId, (Id, Kind)>,
    /// How many requests came.
    came: u64,
    /// Whether the connection speaks ACP v1, as its `initialize` was answered.
    v1: bool,
}

impl Owed {
    /// Keeps a request of the peer's until its answer, numbered in the order it came.
    pub(crate) fn keep(&mut self, id: Id, method: &str) -> ReqId {
        self.came = self.came.saturating_add(1);
        let req = ReqId::new(self.came);
        self.kept.insert(req, (id, Kind::of(method)));
        req
    }

    /// The peer's id of `req`, answered now with `result`; none when it was answered already.
    pub(crate) fn answer(&mut self, req: ReqId, result: &Result<Json, Error>) -> Option<Id> {
        let (id, kind) = self.kept.remove(&req)?;
        if kind == Kind::Initialize
            && let Ok(answer) = result
        {
            let version = answer.value()["protocolVersion"].as_u64();
            self.v1 = version == Some(1);
        }
        Some(id)
    }

    /// The peer's own id of `req`, while it is owed (a question tied to it, `ids`).
    pub(crate) fn wire_id(&self, req: ReqId) -> Option<&Id> {
        self.kept.get(&req).map(|(id, _)| id)
    }

    /// Our number for the request the peer knows by `id`, while it is owed (its
    /// `$/cancel_request`, `ids`).
    pub(crate) fn req_of(&self, id: &Id) -> Option<ReqId> {
        (self.kept.iter()).find_map(|(req, (kept, _))| (kept == id).then_some(*req))
    }

    /// Whether every request still owed waits on a turn's end (none owed included).
    pub(crate) fn only_turns(&self) -> bool {
        self.kept
            .values()
            .all(|(_, kind)| self.v1 && *kind == Kind::Prompt)
    }

    /// Whether nothing is owed.
    pub(crate) fn is_empty(&self) -> bool {
        self.kept.is_empty()
    }
}

/// The core's requests the peer has not answered yet, by their number on this wire. The wire's
/// count is the connection's own: the core's number may stand for two requests in turn (a v1
/// session closed, then loaded again, by the translator), and an id is never used twice.
///
/// No other connection uses it either, of this run or another: a client that keeps a question by
/// its id would, once it came back on a new connection, take a new question for the old one, and
/// answer a permission nobody asked it about.
#[derive(Debug)]
pub(crate) struct Asked {
    /// The connection's own part of every id: the moment it began.
    name: String,
    sent: BTreeMap<u64, Sent>,
    /// How many requests went.
    went: u64,
}

#[derive(Debug)]
struct Sent {
    ask: AskId,
    /// Whether the core took it back: its answer may still come.
    withdrawn: bool,
}

impl Asked {
    /// Nothing asked yet, on a connection that begins now.
    pub(crate) fn beginning() -> Self {
        let since = SystemTime::now().duration_since(UNIX_EPOCH);
        let moment = since.map_or(0, |since| since.as_nanos());
        Self {
            name: format!("{moment:x}"),
            sent: BTreeMap::new(),
            went: 0,
        }
    }

    /// Keeps a request of the core's until its answer; its id on the wire.
    pub(crate) fn keep(&mut self, ask: AskId) -> Id {
        self.went = self.went.saturating_add(1);
        let sent = Sent {
            ask,
            withdrawn: false,
        };
        self.sent.insert(self.went, sent);
        self.id(self.went)
    }

    /// The core's number for the request the peer answers as `id`; none when nothing waits for
    /// that answer.
    pub(crate) fn answered(&mut self, id: &Id) -> Option<AskId> {
        let number = self.number(id)?;
        self.sent.remove(&number).map(|sent| sent.ask)
    }

    /// The core's number for the request the peer names as `id`, while the core waits on it.
    pub(crate) fn ask_of(&self, id: &Id) -> Option<AskId> {
        (self.sent.get(&self.number(id)?))
            .filter(|sent| !sent.withdrawn)
            .map(|sent| sent.ask)
    }

    /// The wire id of a request the core takes back now; none when it was answered or taken back
    /// already.
    pub(crate) fn withdraw(&mut self, ask: AskId) -> Option<Id> {
        let (number, sent) =
            (self.sent.iter_mut()).find(|(_, sent)| sent.ask == ask && !sent.withdrawn)?;
        sent.withdrawn = true;
        let number = *number;
        Some(self.id(number))
    }

    /// Every request still waiting, oldest first: the connection ended, and none will be
    /// answered.
    pub(crate) fn rest(self) -> impl Iterator<Item = AskId> {
        self.sent.into_values().map(|sent| sent.ask)
    }

    fn id(&self, number: u64) -> Id {
        Id::Text(format!("{}-{number}", self.name))
    }

    /// The number of one of our ids; none for any other.
    fn number(&self, id: &Id) -> Option<u64> {
        let Id::Text(text) = id else {
            return None;
        };
        let number = text.strip_prefix(&self.name)?.strip_prefix('-')?;
        number.parse().ok()
    }
}
