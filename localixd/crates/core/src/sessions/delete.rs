//! `session/delete`: a running turn cancelled and ended first, then deleted in its harness, and
//! nothing of it kept; the other machines hear.

use localixd_contracts::acp::Error;
use localixd_contracts::ids::SessionId;
use serde_json::json;

use super::system::discard;
use super::wait::DeletedWait;
use super::{Event, Sessions, Wait, Waiting};
use crate::World;
use crate::effect::StoreCall;
use crate::machine::{self, Caller};

impl Sessions {
    pub(super) fn delete(&mut self, world: &mut World, from: Caller, id: &SessionId) {
        if self.live.owned_by(from.conn).contains(id) {
            discard(self, world, id);
            return world.answer(from.conn, from.req, Ok(json!({})));
        }
        let waiting = Wait::Deleting {
            from,
            id: id.clone(),
            aside: world.asides.contains(id),
        };
        world.store(
            StoreCall::Get(id.clone()),
            machine::Waiting::Sessions(Waiting(waiting)),
        );
    }

    /// The record of a session to delete: its turn cancelled, then deleted in its harness.
    pub(super) fn deleting(
        &mut self,
        world: &mut World,
        (from, aside): (Caller, bool),
        id: &SessionId,
        record: Option<localixd_contracts::store::SessionRecord>,
    ) {
        let Some(record) = record else {
            return world.answer(from.conn, from.req, Ok(json!({})));
        };
        if self.live.get(id).is_some_and(|live| live.running) {
            self.cancel(world, id);
            self.fail_turn(world, id, "the session was deleted");
        } else if self.live.get(id).is_some_and(|live| !live.asks.is_empty()) {
            self.cancel_asks(world, id);
        }
        let params = json!({ "sessionId": record.harness_session });
        let waiting = Wait::Deleted(Box::new(DeletedWait {
            from,
            id: id.clone(),
            harness: record.harness.clone(),
            harness_session: record.harness_session,
            cwd: record.cwd,
            aside,
        }));
        if let Err(error) = world.ask_harness(
            &record.harness,
            "session/delete",
            params,
            machine::Waiting::Sessions(Waiting(waiting)),
        ) {
            world.answer(from.conn, from.req, Err(error));
        }
    }

    /// Deleted in its harness: nothing of it is kept, and the other machines hear.
    pub(super) fn deleted(&mut self, world: &mut World, deleted: DeletedWait) {
        let DeletedWait {
            from,
            id,
            harness,
            harness_session,
            cwd,
            aside,
        } = deleted;
        forget(self, world, &id);
        let waiting = machine::Waiting::Sessions(Waiting(Wait::Written));
        world.store(StoreCall::Remove(id.clone()), waiting);
        // An application's own dialog that is one no more was deleted by another request meanwhile:
        // that was heard already, and the list would take this for a chat's.
        if !aside || world.asides.contains(&id) {
            world.emit(machine::Event::Sessions(Event::Deleted {
                session: id,
                harness,
                harness_session,
                cwd,
            }));
        }
        world.answer(from.conn, from.req, Ok(json!({})));
    }
}

/// Nothing of the session is kept here any more; whoever waits for it is told.
pub(super) fn forget(sessions: &mut Sessions, world: &mut World, id: &SessionId) {
    sessions.disarm_open(world, id);
    sessions.cancel_asks(world, id);
    if let Some(mut live) = sessions.live.remove(id) {
        sessions.fail_queued(world, id, &mut live);
    }
    sessions.held.forget(id);
    sessions.mergers.remove(id);
    sessions.seen.remove(id);
    sessions.retitling.remove(id);
    sessions.streams.drop(id);
    for waiter in sessions.prompts.forget(id) {
        let error = Error::session_not_found(id.as_str().to_owned());
        if let Some(from) = waiter.client() {
            world.answer(from.conn, from.req, Err(error));
        }
    }
    for watched in sessions.watching.values_mut() {
        watched.remove(id);
    }
}
