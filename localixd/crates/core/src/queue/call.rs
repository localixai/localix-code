//! What a client asks of a session's queue, read once at the edge, and each call put in the line
//! of its session, or answered at once when nothing waits there.

use localixd_contracts::access::Capability;
use localixd_contracts::acp::Error;
use localixd_contracts::ext::queue::{
    PromptKey, QueueGetResult, QueueKeyParams, QueueNowParams, QueueNowResult, QueuePutParams,
    QueueRemoveResult, QueueResumeParams,
};
use localixd_contracts::ids::SessionId;
use localixd_contracts::wire::Count;
use serde_json::{Value, json};

use super::Queues;
use super::decide;
use super::item::Item;
use super::step::Step;
use crate::access::touches::{Touched, Touches};
use crate::access::{allows, refused};
use crate::machine::{Caller, Place};
use crate::route::{Family, Parsed, params};
use crate::{ConnId, World};

/// The most calls that wait for one queue's write (S6): each write is one short transaction, so
/// past it a client does not wait for its answers.
const STEPS: usize = 64;

/// A client's request of a session's queue.
#[derive(Debug, PartialEq)]
pub enum Call {
    /// `_ai.localix/queue/put`, boxed: its prompt is a large part of a request.
    Put(Box<QueuePutParams>),
    /// `_ai.localix/queue/get`.
    Get(QueueKeyParams),
    /// `_ai.localix/queue/remove`.
    Remove(QueueKeyParams),
    /// `_ai.localix/queue/now`.
    Now(QueueNowParams),
    /// `_ai.localix/queue/resume`.
    Resume(QueueResumeParams),
}

impl Call {
    /// The session whose queue it is.
    #[must_use]
    pub const fn session(&self) -> &SessionId {
        match self {
            Self::Put(asked) => &asked.session_id,
            Self::Get(asked) | Self::Remove(asked) => &asked.session_id,
            Self::Now(asked) => &asked.session_id,
            Self::Resume(asked) => &asked.session_id,
        }
    }
}

impl Family for Call {
    fn parse(method: &str, given: Value) -> Parsed<Self> {
        Parsed::Mine(match method {
            "_ai.localix/queue/put" => params(given).map(|asked| Self::Put(Box::new(asked))),
            "_ai.localix/queue/get" => params(given).map(Self::Get),
            "_ai.localix/queue/remove" => params(given).map(Self::Remove),
            "_ai.localix/queue/now" => params(given).map(Self::Now),
            "_ai.localix/queue/resume" => params(given).map(Self::Resume),
            _ => return Parsed::Other(given),
        })
    }

    fn method(&self) -> &'static str {
        match self {
            Self::Put(_) => "_ai.localix/queue/put",
            Self::Get(_) => "_ai.localix/queue/get",
            Self::Remove(_) => "_ai.localix/queue/remove",
            Self::Now(_) => "_ai.localix/queue/now",
            Self::Resume(_) => "_ai.localix/queue/resume",
        }
    }
}

/// Every call names its session: the gate asks `sessions.prompt` there. What `now` needs besides,
/// when a turn runs, is decided here ([`Queues::asked`]).
impl Touches for Call {
    fn touches(&self) -> Touched<'_> {
        Touched::session(self.session().as_str())
    }
}

impl Queues {
    /// A client's call, past the gate; `place` is where its session runs, when it is live.
    pub(crate) fn asked(
        &mut self,
        world: &mut World,
        from: Caller,
        call: Call,
        place: Option<&Place>,
    ) {
        let session = call.session().clone();
        let cancel = may_cancel(world, from.conn, place);
        let fresh = self.fresh(world);
        let stands = (self.lines.get(&session)).map_or(fresh.stands, |line| line.stands);
        // Of a call made again, the count it was first said at; of any other, the count now.
        let said = |named: Option<Count>| named.map_or(stands, u64::from);
        let step = match call {
            Call::Put(asked) => match put(world, (from, stands), &session, *asked) {
                Ok(step) => step,
                Err(error) => return world.answer(from.conn, from.req, Err(error)),
            },
            Call::Now(_) if !cancel && place.is_some_and(|place| place.running) => {
                let error = refused(Capability::SessionsCancel);
                return world.answer(from.conn, from.req, Err(error));
            }
            Call::Now(QueueNowParams { key, stands, .. }) => Step::Now {
                from,
                key,
                cancel,
                stands: said(stands),
            },
            Call::Get(QueueKeyParams { key, .. }) => Step::Get { from, key },
            Call::Remove(QueueKeyParams { key, .. }) => Step::Remove { from, key },
            Call::Resume(QueueResumeParams { stands, .. }) => Step::Resume {
                from,
                stands: said(stands),
            },
        };
        if !matches!(step, Step::Put { .. }) && !self.lines.contains_key(&session) {
            return self.of_none(world, &session, &step);
        }
        let line = self.lines.entry(session.clone()).or_insert(fresh);
        if line.steps.len() >= STEPS {
            let error = Error::internal_error().data("too many calls wait for this queue");
            return world.answer(from.conn, from.req, Err(error));
        }
        line.steps.push_back(step);
        self.stirred.insert(session);
    }

    /// Answers a call on a queue with nothing in it.
    fn of_none(&self, world: &mut World, session: &SessionId, step: &Step) {
        let state = |key: &PromptKey| self.spent.state(session, key).map(Into::into);
        match step {
            Step::Get { from, key } => {
                let (prompt, state, meta) = (None, state(key), None);
                let result = QueueGetResult {
                    prompt,
                    state,
                    meta,
                };
                world.answer_with(from.conn, from.req, &result);
            }
            Step::Remove { from, key } => {
                let (removed, state, meta) = (false, state(key), None);
                let result = QueueRemoveResult {
                    removed,
                    state,
                    meta,
                };
                world.answer_with(from.conn, from.req, &result);
            }
            Step::Now { from, key, .. } => {
                let (state, meta) = (state(key), None);
                world.answer_with(from.conn, from.req, &QueueNowResult { state, meta });
            }
            Step::Resume { from, .. } => world.answer(from.conn, from.req, Ok(json!({}))),
            Step::Put { .. } | Step::Gone(_) | Step::Waits(_) => {}
        }
    }
}

/// The step of a put, its prompt read as ACP has one, asked when its queue had been made to stand
/// `stands` times.
fn put(
    world: &World,
    (from, stands): (Caller, u64),
    session: &SessionId,
    asked: QueuePutParams,
) -> Result<Step, Error> {
    let prompt = decide::read(session, asked.prompt)?;
    let grant = world
        .peers()
        .get(from.conn)
        .map(|peer| peer.grant().clone());
    let Some(grant) = grant else {
        return Err(Error::internal_error().data("the client is gone"));
    };
    let device = (grant.device.clone(), Some(grant));
    let item = Item::new(asked.key, device, world.wall_millis(), prompt);
    Ok(Step::Put {
        from,
        item: Box::new(item),
        instead: asked.instead.unwrap_or_default(),
        resume: (asked.resume == Some(true)).then_some(stands),
    })
}

/// Whether `conn`'s device may stop a turn of a session at `place`; of one that is not live, only a
/// device that may anywhere: a turn may have begun by the time the call is done.
fn may_cancel(world: &World, conn: ConnId, place: Option<&Place>) -> bool {
    let folder = place.map(|place| place.cwd.as_str());
    let harness = place.map(|place| &place.harness);
    (world.peers().get(conn))
        .is_some_and(|peer| allows(peer.grant(), Capability::SessionsCancel, folder, harness))
}
