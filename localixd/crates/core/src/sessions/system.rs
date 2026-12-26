//! System sessions (`ai.localix/kind` `system`, LXD-062): an application's own question to an
//! agent, which is no chat of the person's. The connection that made one is the only one that
//! knows it: no list holds it (`index/own.rs`), no other connection may name it (`access.rs`), and
//! it takes nothing of the person's chats: not the spare made ahead for the next one (`spare.rs`),
//! nor a place among the sessions held open. As nobody else could ever see its question or stop
//! its turn, it ends with its maker: closed, or its connection gone, its turn is cancelled and it
//! is deleted in its harness (the exception to D6). A harness that has no `session/delete` is asked
//! to close it, and the daemon forgets it either way.
//!
//! Only this machine's own programs make one (the device `local`): a session no person sees is no
//! thing to let another device start. What was not deleted, as its harness's process or the daemon
//! ended first, is deleted as that harness is next ready; the store tells of those a daemon before
//! this one left (`Boot::leftover`).
//!
//! An application that is to go on with its dialog the next time it runs asks for an `aside`: as
//! unlisted as a system session and as much this machine's own, but nobody's in particular. It lives
//! as a chat does: held open or closed in its harness once nobody watches it, opened again by its id
//! (`open.rs`), there after the daemon ends, and gone when it is deleted. Its turn does not outlive
//! the connection of the last client that watches it: no list and no other device shows that it asks.

use std::collections::BTreeMap;

use localixd_contracts::access::RefusalReason;
use localixd_contracts::acp::Error;
use localixd_contracts::ids::{DeviceId, HarnessId, SessionId};
use localixd_contracts::meta::{MetaKey, SessionKind};
use localixd_contracts::store::{ASIDES_MOST, Mark, SessionRecord};
use localixd_contracts::time::Now;
use localixd_contracts::wire::Meta;
use serde_json::json;

use super::delete::forget;
use super::live::Live;
use super::moves::close_in;
use super::{Event, Sessions, Wait, Waiting};
use crate::effect::StoreCall;
use crate::{ConnId, Level, Log, World, access, machine};

/// Whose a system session is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Owner {
    /// The connection that made it.
    pub(crate) conn: ConnId,
    /// When it did.
    pub(crate) since: Now,
}

/// A system session its harness may still keep.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Leftover {
    pub(super) id: SessionId,
    pub(super) harness: HarnessId,
    pub(super) theirs: String,
}

/// The kind a `session/new` asks for by its `_meta`, and whether `conn` may have one so.
pub(super) fn kind_for(
    world: &World,
    conn: ConnId,
    meta: Option<&Meta>,
) -> Result<SessionKind, Error> {
    let key = MetaKey::Kind.as_str();
    let kind = match meta.and_then(|meta| meta.get(key)) {
        None => SessionKind::Chat,
        Some(asked) => serde_json::from_value(asked.clone()).map_err(|_unknown| {
            Error::invalid_params().data(json!({ key: asked, "reason": "no such kind of session" }))
        })?,
    };
    let here =
        (world.peers().get(conn)).is_some_and(|peer| peer.grant().device == DeviceId::local());
    match kind {
        SessionKind::System | SessionKind::Aside if !here => {
            Err(access::refusal(RefusalReason::NotGranted, None))
        }
        SessionKind::Chat | SessionKind::System | SessionKind::Aside => {
            no_room(world, kind).map_or(Ok(kind), Err)
        }
    }
}

/// Why no session of `kind` may be added to those there are (S6): an application's own dialog lasts
/// until it is deleted, and one that is forgotten is seen by nobody.
pub(super) fn no_room(world: &World, kind: SessionKind) -> Option<Error> {
    (kind == SessionKind::Aside && world.asides.len() >= ASIDES_MOST).then(|| {
        access::invalid_reason(&format!(
            "applications keep {ASIDES_MOST} dialogs of their own here already, the most there may \
             be; one that is not needed is deleted by session/delete"
        ))
    })
}

/// The log says which application made a session of its own.
fn logged(world: &mut World, event: &'static str, (conn, harness): (ConnId, &HarnessId)) {
    let who = (world.peers().get(conn)).and_then(|peer| peer.called().map(str::to_owned));
    world.log(
        Log::new(Level::Info, event)
            .with("harness", harness.as_str())
            .with("client", who.unwrap_or_default()),
    );
}

/// `conn` has made one: the log says which application, and the store keeps that it is no chat, so
/// that a daemon started again lists it to nobody.
pub(super) fn made(world: &mut World, conn: ConnId, live: &mut Live, id: &SessionId) {
    live.owner = Some(Owner {
        conn,
        since: world.now(),
    });
    logged(world, "session.system", (conn, &live.harness));
    let call = StoreCall::Mark {
        id: id.clone(),
        mark: Mark::System,
    };
    world.store(call, written());
}

/// `conn` has made a dialog of its own in `harness`: the log says which application, and the store
/// keeps that it is no chat.
pub(super) fn aside(world: &mut World, made: (ConnId, &HarnessId), id: &SessionId) {
    logged(world, "session.aside", made);
    world.asides.insert(id.clone());
    let call = StoreCall::Mark {
        id: id.clone(),
        mark: Mark::Aside,
    };
    world.store(call, written());
}

/// Nothing waits on what the store is told.
const fn written() -> machine::Waiting {
    machine::Waiting::Sessions(Waiting(Wait::Written))
}

/// A connection that watched the session is gone. With the last of them nobody sees an aside's
/// question or can stop its turn, so that is cancelled, and the dialog stays (the other exception to
/// D6).
pub(super) fn unwatched(sessions: &mut Sessions, world: &mut World, id: &SessionId) {
    let left = |live: &Live| live.peers.is_empty() && (live.turning() || !live.asks.is_empty());
    if world.asides.contains(id) && sessions.live.get(id).is_some_and(left) {
        super::cancelled::stopped(sessions, world, id);
    }
}

/// Every system session of a connection that is gone is ended.
pub(super) fn discard_of(sessions: &mut Sessions, world: &mut World, conn: ConnId) {
    for id in sessions.live.owned_by(conn) {
        discard(sessions, world, &id);
    }
}

/// Ends a system session: its turn cancelled, the session forgotten here and deleted there.
pub(super) fn discard(sessions: &mut Sessions, world: &mut World, id: &SessionId) {
    let Some(live) = sessions.live.get(id) else {
        return;
    };
    let Some(owner) = live.owner else {
        return;
    };
    let cwd = live.cwd.clone();
    let left = Leftover {
        id: id.clone(),
        harness: live.harness.clone(),
        theirs: live.harness_session.clone(),
    };
    if live.running {
        sessions.cancel(world, id);
        sessions.fail_turn(world, id, "the session was closed");
    } else {
        sessions.cancel_asks(world, id);
    }
    forget(sessions, world, id);
    let lasted = (world.now().as_millis()).saturating_sub(owner.since.as_millis());
    world.log(
        Log::new(Level::Info, "session.system_ended")
            .with("harness", left.harness.as_str())
            .with("ms", lasted),
    );
    world.emit(machine::Event::Sessions(Event::Deleted {
        session: id.clone(),
        harness: left.harness.clone(),
        harness_session: left.theirs.clone(),
        cwd,
    }));
    sessions.leftover.clear(world, left);
}

/// The system sessions to be deleted in each harness as it is next ready.
#[derive(Debug, Default)]
pub(super) struct Leftovers(BTreeMap<HarnessId, Vec<Leftover>>);

impl Leftovers {
    /// Those a daemon before this one left behind.
    pub(super) fn of(records: &[SessionRecord]) -> Self {
        let mut leftover = Self::default();
        for record in records {
            leftover.keep(Leftover {
                id: record.id.clone(),
                harness: record.harness.clone(),
                theirs: record.harness_session.clone(),
            });
        }
        leftover
    }

    fn keep(&mut self, left: Leftover) {
        let there = self.0.entry(left.harness.clone()).or_default();
        there.push(left);
    }

    /// Has the harness delete what it keeps of one, now or as it is next ready.
    fn clear(&mut self, world: &mut World, left: Leftover) {
        if !world.pool().ready(&left.harness) {
            return self.keep(left);
        }
        let params = json!({ "sessionId": left.theirs });
        let waiting = Waiting(Wait::Cleared(Box::new(left.clone())));
        let waiting = machine::Waiting::Sessions(waiting);
        if (world.ask_harness(&left.harness, "session/delete", params, waiting)).is_err() {
            self.keep(left);
        }
    }

    /// The harness answered: it is gone there, or cannot be deleted and is closed. One whose
    /// process ended instead is asked again.
    pub(super) fn cleared(&mut self, world: &mut World, left: Leftover, deleted: bool) {
        if !deleted {
            if !world.pool().ready(&left.harness) {
                return self.keep(left);
            }
            close_in(world, &left.harness, &left.theirs);
        }
        world.store(StoreCall::Remove(left.id), written());
    }

    /// `harness` is ready: what was left there is deleted.
    pub(super) fn ready(&mut self, world: &mut World, harness: &HarnessId) {
        for left in self.0.remove(harness).unwrap_or_default() {
            self.clear(world, left);
        }
    }
}
