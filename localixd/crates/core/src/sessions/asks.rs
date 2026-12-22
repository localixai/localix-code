//! A harness's questions: a permission (`session/request_permission`), a form or a link
//! (`elicitation/create`, `elicit.rs`), put to every watcher whose device may answer
//! (`sessions.approve`, in a session it may read) and, for a form or a link, whose client said it
//! takes that mode at `initialize` (ACP: "Agents MUST NOT request a mode the Client has not
//! advertised"). The first answer wins and the others are withdrawn with `$/cancel_request`. A
//! question asked while nobody who takes it watches waits, and goes to whoever opens the session
//! next and takes it. A watcher whose device may answer no more has its questions taken back
//! (`narrowed.rs`). A cancelled turn answers each as cancelled, in its own method's words.

use std::collections::BTreeMap;

use localixd_contracts::access::{Capability, Decision};
use localixd_contracts::frame::AskId;
use localixd_contracts::ids::{HarnessId, SessionId};
use localixd_contracts::meta::MetaKey;
use serde_json::{Value, json};

use super::live::Live;
use super::{Sessions, Wait, Waiting};
use crate::machine::{self, HarnessCaller};
use crate::{ConnId, Takes, World};

/// The method a permission is asked of a client with.
const PERMISSION: &str = "session/request_permission";
/// The method a form or a link is asked of a client with.
const ELICITATION: &str = "elicitation/create";

/// What a question is.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum Kind {
    /// A permission for a tool call.
    Permission,
    /// A form to fill (`elicitation/create`, `form`).
    Form,
    /// A link to open (`elicitation/create`, `url`).
    Url,
}

impl Kind {
    pub(super) const fn method(&self) -> &'static str {
        match self {
            Self::Permission => PERMISSION,
            Self::Form | Self::Url => ELICITATION,
        }
    }

    /// What it is answered with when cancelled, in its method's words.
    pub(super) fn cancelled(&self) -> Value {
        match self {
            Self::Permission => json!({ "outcome": { "outcome": "cancelled" } }),
            Self::Form | Self::Url => json!({ "action": "cancel" }),
        }
    }

    /// Whether a client that said it takes `takes` may be put it.
    pub(super) const fn taken_by(&self, takes: Takes) -> bool {
        match self {
            Self::Permission => true,
            Self::Form => takes.form,
            Self::Url => takes.url,
        }
    }
}

/// One question put to the session's watchers.
#[derive(Debug, Clone)]
struct Open {
    session: SessionId,
    from: HarnessCaller,
    kind: Kind,
    params: Value,
    /// The clients it was put to, and the core's number for each.
    sent: BTreeMap<ConnId, AskId>,
}

/// Every open question, by the sessions' number for it.
#[derive(Debug, Clone, Default)]
pub(super) struct Asks {
    open: BTreeMap<u64, Open>,
    next: u64,
    /// The links put to watchers whose completion may still come, oldest first, each by its
    /// `elicitationId` with its session (`elicit.rs`); at most [`super::elicit::LINKS`].
    pub(super) links: std::collections::VecDeque<(String, SessionId)>,
    /// The questions tied to a request rather than a session (`tied.rs`).
    pub(super) tied: super::tied::Tied,
}

impl Asks {
    /// The kind of open question `number`.
    pub(super) fn kind_of(&self, number: u64) -> Option<&Kind> {
        self.open.get(&number).map(|open| &open.kind)
    }
}

/// Whether `conn`'s device may answer a question of `kind` in the session `live` and its client
/// takes one: it may read that session, wherever it is now, and may answer questions (S1).
fn answers(world: &World, conn: ConnId, live: &Live, kind: &Kind) -> bool {
    super::feed::covers(world, conn, &live.cwd, &live.harness)
        && world.peers().get(conn).is_some_and(|peer| {
            peer.grant().decisions.of(Capability::SessionsApprove) != Decision::Deny
                && kind.taken_by(peer.takes())
        })
}

/// Who a harness's question is from, as the daemon serves it.
enum Asker {
    /// One of the daemon's sessions.
    Session(SessionId),
    /// A subagent's own session, started in this session of the daemon's.
    Subagent(SessionId),
}

impl Asker {
    /// The session whose watchers answer it.
    fn session(self) -> SessionId {
        match self {
            Self::Session(id) | Self::Subagent(id) => id,
        }
    }
}

impl Sessions {
    /// A harness asks permission: put to the session's watchers, or answered cancelled when the
    /// daemon serves no such session.
    pub(super) fn permission(&mut self, world: &mut World, from: HarnessCaller, params: Value) {
        self.ask(world, from, Kind::Permission, params);
    }

    /// The daemon's session whose watchers answer a harness's question, by the harness's own id
    /// of the session it names: that session, or, when it names a subagent's own session, the
    /// session that started it.
    pub(super) fn asked_of(
        &self,
        world: &World,
        from: HarnessCaller,
        params: &Value,
    ) -> Option<SessionId> {
        self.asker(world, from, params).map(Asker::session)
    }

    fn asker(&self, world: &World, from: HarnessCaller, params: &Value) -> Option<Asker> {
        let harness: HarnessId = world.pool().harness_of(from.conn).cloned()?;
        let named = params["sessionId"].as_str()?;
        self.live
            .of(&harness, named)
            .map(Asker::Session)
            .or_else(|| self.live.parent_of(&harness, named).map(Asker::Subagent))
    }

    /// A question of `kind`: put to the session's watchers who take it, or answered cancelled
    /// when the daemon serves no such session.
    pub(super) fn ask(
        &mut self,
        world: &mut World,
        from: HarnessCaller,
        kind: Kind,
        mut params: Value,
    ) {
        let Some(asker) = self.asker(world, from, &params) else {
            return world.answer_harness(from.conn, from.req, Ok(kind.cancelled()));
        };
        // A subagent's question keeps its own id, the one its updates reach the watchers under, and
        // names the chat: a client that opened it since may not have been told of the subagent.
        match &asker {
            Asker::Session(id) => params["sessionId"] = id.as_str().into(),
            Asker::Subagent(id) => {
                super::subagents::say(&mut params, MetaKey::Chat, id.as_str().into());
            }
        }
        let id = asker.session();
        // What the agent said before asking reaches every watcher before the question.
        self.flush(world, &id);
        self.asks.next += 1;
        let number = self.asks.next;
        let open = Open {
            session: id.clone(),
            from,
            kind,
            params,
            sent: BTreeMap::new(),
        };
        self.asks.open.insert(number, open);
        let peers: Vec<ConnId> = self.live.get_mut(&id).map_or_else(Vec::new, |live| {
            live.asks.insert(number);
            live.peers.iter().copied().collect()
        });
        self.turned(world, &id);
        for conn in peers {
            self.offer(world, number, conn);
        }
    }

    fn offer(&mut self, world: &mut World, number: u64, conn: ConnId) {
        let Some(open) = self.asks.open.get_mut(&number) else {
            return;
        };
        let live = self.live.get(&open.session);
        if open.sent.contains_key(&conn)
            || !live.is_some_and(|live| answers(world, conn, live, &open.kind))
        {
            return;
        }
        let waiting = machine::Waiting::Sessions(Waiting(Wait::Answer { ask: number, conn }));
        let ask = world.ask_client(conn, open.kind.method(), open.params.clone(), waiting);
        open.sent.insert(conn, ask);
    }

    /// A client joined the session: every question still open is put to it.
    pub(super) fn offer_asks(&mut self, world: &mut World, id: &SessionId, conn: ConnId) {
        let numbers: Vec<u64> = self
            .live
            .get(id)
            .map_or_default(|live| live.asks.iter().copied().collect());
        for number in numbers {
            self.offer(world, number, conn);
        }
    }

    /// A client left the session: its questions are taken back from it.
    pub(super) fn withdraw_asks(&mut self, world: &mut World, id: &SessionId, conn: ConnId) {
        for open in self
            .asks
            .open
            .values_mut()
            .filter(|open| open.session == *id)
        {
            if let Some(ask) = open.sent.remove(&conn) {
                world.withdraw(conn, ask);
            }
        }
    }

    /// `conn`'s grant was replaced: each question it was put and may no longer answer is taken back
    /// from it, so an answer it still sends reaches nobody. The question stays open for the other
    /// watchers and for whoever opens the session next (D6).
    pub(super) fn retract_asks(&mut self, world: &mut World, conn: ConnId) {
        for open in self.asks.open.values_mut() {
            let live = self.live.get(&open.session);
            if !live.is_some_and(|live| answers(world, conn, live, &open.kind))
                && let Some(ask) = open.sent.remove(&conn)
            {
                world.withdraw(conn, ask);
            }
        }
    }

    /// Question `number` is open no more: taken back from every client it is still put to.
    fn take_ask(&mut self, world: &mut World, number: u64) -> Option<Open> {
        let mut open = self.asks.open.remove(&number)?;
        for (conn, ask) in std::mem::take(&mut open.sent) {
            world.withdraw(conn, ask);
        }
        if let Some(live) = self.live.get_mut(&open.session) {
            live.asks.remove(&number);
        }
        Some(open)
    }

    /// Every question of the session answered as cancelled, and taken back from its clients.
    pub(super) fn cancel_asks(&mut self, world: &mut World, id: &SessionId) {
        let numbers: Vec<u64> = self
            .live
            .get_mut(id)
            .map_or_default(|live| std::mem::take(&mut live.asks).into_iter().collect());
        for number in numbers {
            if let Some(open) = self.take_ask(world, number) {
                world.answer_harness(open.from.conn, open.from.req, Ok(open.kind.cancelled()));
            }
        }
        self.turned(world, id);
    }

    /// A client answered a question: the first answer is the harness's, the rest withdrawn. A
    /// client that failed it (it left) leaves the question open for the others.
    pub(super) fn asked(
        &mut self,
        world: &mut World,
        number: u64,
        conn: ConnId,
        result: Result<Value, localixd_contracts::acp::Error>,
    ) {
        if let Some(open) = self.asks.open.get_mut(&number) {
            open.sent.remove(&conn);
        }
        let Ok(answer) = result else {
            return;
        };
        let Some(open) = self.take_ask(world, number) else {
            return;
        };
        world.answer_harness(open.from.conn, open.from.req, Ok(answer));
        self.turned(world, &open.session);
    }

    /// A harness withdrew a question of its own (`$/cancel_request`, `from` as the edge numbers
    /// it), tied to a request or put to a session's watchers: taken back from every client it was
    /// put to, so a late answer reaches nobody, and the harness's request answered `-32800`, as
    /// a receiver answers a cancelled request. One naming no question open does nothing.
    pub(crate) fn withdrawn(&mut self, world: &mut World, from: HarnessCaller) {
        if self.asks_withdrawn(world, from) || self.tied_withdrawn(world, from) {
            let cancelled = localixd_contracts::acp::Error::request_cancelled();
            world.answer_harness(from.conn, from.req, Err(cancelled));
        }
    }

    /// The harness withdrew its session question `from`: taken back from every watcher it was put
    /// to; whether it was one.
    fn asks_withdrawn(&mut self, world: &mut World, from: HarnessCaller) -> bool {
        let number =
            (self.asks.open.iter()).find_map(|(n, open)| (open.from == from).then_some(*n));
        let Some(open) = number.and_then(|number| self.take_ask(world, number)) else {
            return false;
        };
        self.turned(world, &open.session);
        true
    }

    /// The harness's process ended: its sessions are closed in it, their turns failed and their
    /// questions withdrawn (there is nobody to answer).
    pub(super) fn harness_ended(&mut self, world: &mut World, harness: &HarnessId) {
        self.tied_ended(world, harness);
        for id in self.live.in_harness(harness) {
            self.disarm_open(world, &id);
            let name = super::picker::name_of(world.pool(), harness);
            let why = format!("{name} stopped: its process ended");
            self.fail_turn(world, &id, &why);
            self.fail_subagents(world, &id, &why);
            let (was_background, numbers): (usize, Vec<u64>) =
                self.live.get_mut(&id).map_or_default(|live| {
                    live.open = false;
                    live.replay = None;
                    let was_background = std::mem::take(&mut live.background);
                    (
                        was_background,
                        std::mem::take(&mut live.asks).into_iter().collect(),
                    )
                });
            for number in numbers {
                self.take_ask(world, number);
            }
            self.streams
                .counted(&id, super::stream::Stream::drop_replay);
            self.turned(world, &id);
            self.went(world, &id);
            if was_background > 0 {
                self.settled(world, &id);
            }
        }
    }
}
