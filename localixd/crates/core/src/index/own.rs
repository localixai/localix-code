//! The daemon's own sessions, applied as they change: made (or moved to another harness), a turn's
//! edges (an edge that leaves the state as it was is never told: the sessions raise edges only), a
//! title the harness gave, deleted. A making and a turn's edges stamp the session's moment; a
//! title is told only when it is new and moves nothing (a harness says it again at every
//! opening).
//!
//! A session made enters the list at its first turn, not at its making (a product rule of the
//! list, D5: the harness keeps nothing of a session never prompted). Until then it is held apart,
//! changed quietly, and a deletion of it is told to nobody; its first turn lists it and tells
//! `created` with that moment. One already listed stays listed when it moves to another harness.

use localixd_contracts::ext::sessions::SessionOp;
use localixd_contracts::ids::{HarnessId, SessionId};
use localixd_contracts::meta::{SessionOrigin, TurnState};

use localixd_contracts::store::Mark;

use super::changes::Where;
use super::rows::Row;
use super::{Event, Index, Turn, stamp};
use crate::effect::StoreCall;
use crate::{World, machine, sessions};

impl Index {
    /// What the sessions raised.
    pub(crate) fn own_event(&mut self, world: &mut World, event: &sessions::Event) {
        if self.of_system(world, event) {
            return;
        }
        match event {
            sessions::Event::Created {
                session,
                harness,
                cwd,
                making,
                ..
            } => {
                self.made(world, session, (harness, cwd), *making);
                world.emit(machine::Event::Index(Event::Listed(session.clone())));
            }
            sessions::Event::Turned { session, shown, .. } => {
                let state = shown.state;
                let since = world.wall();
                let ended = self.turns.get(session).is_some_and(|was| {
                    was.shown.state != TurnState::Idle && was.shown.turn == shown.turn
                });
                let turn = Turn {
                    shown: shown.clone(),
                    since: since.clone(),
                };
                self.turns.insert(session.clone(), turn);
                if state != TurnState::Idle
                    && let Some(row) = self.unturned.remove(session)
                {
                    return self.first_turn(world, row);
                }
                // A turn begins when the person writes: the row moves to the top then and only
                // then. A turn's end changes the time shown and moves nothing, and opening a
                // session (a load says idle of one already idle) changes neither (LXD-051).
                if state != TurnState::Idle && !ended {
                    mark(world, session, Mark::Prompted(world.wall_millis()));
                    self.restamp(world, session);
                } else if ended {
                    mark(world, session, Mark::Messaged(world.wall_millis()));
                    self.reshow(world, session);
                }
                if state == TurnState::Idle && ended {
                    self.turn_ended(world, session, shown, since);
                }
            }
            sessions::Event::Titled { session, title } => {
                self.titled(world, session, title);
                // Raised for every title: the sessions hold its update until the list has it.
                world.emit(machine::Event::Index(Event::Retitled(session.clone())));
            }
            sessions::Event::Offers(_)
            | sessions::Event::Ended { .. }
            | sessions::Event::Stopped { .. }
            | sessions::Event::Prompted { .. } => {}
            sessions::Event::Deleted {
                session,
                harness,
                cwd,
                ..
            } => self.deleted(world, session, harness, cwd),
        }
    }

    /// Whether the session is an application's own, made in this run or before it.
    fn is_apart(&self, world: &World, session: &SessionId) -> bool {
        self.apart.contains(session) || world.asides.contains(session)
    }

    /// Whether the event is of an application's own session, of which the list keeps and tells nothing: the
    /// sessions hear only what they wait for.
    fn of_system(&mut self, world: &mut World, event: &sessions::Event) -> bool {
        match event {
            sessions::Event::Created {
                session, making, ..
            } => {
                let own = sessions::event::Making::Aside;
                if matches!(making, sessions::event::Making::System(_)) || *making == own {
                    self.apart.insert(session.clone());
                }
                let apart = self.is_apart(world, session);
                if apart {
                    world.emit(machine::Event::Index(Event::Listed(session.clone())));
                }
                apart
            }
            sessions::Event::Titled { session, .. } => {
                let apart = self.is_apart(world, session);
                if apart {
                    world.emit(machine::Event::Index(Event::Retitled(session.clone())));
                }
                apart
            }
            sessions::Event::Turned { session, .. }
            | sessions::Event::Ended { session, .. }
            | sessions::Event::Stopped { session, .. }
            | sessions::Event::Prompted { session, .. } => self.is_apart(world, session),
            // The last that is heard of it: nobody asks again whose it was.
            sessions::Event::Deleted { session, .. } => {
                self.apart.remove(session) | world.asides.remove(session)
            }
            sessions::Event::Offers(_) => false,
        }
    }

    /// A session the sessions made: its row as they say it. One listed is told now; one with no
    /// turn yet is held out of the list until its first.
    fn made(
        &mut self,
        world: &mut World,
        session: &SessionId,
        (harness, cwd): (&HarnessId, &str),
        making: sessions::event::Making,
    ) {
        let listed = self.rows.get(session).is_some();
        let before = self
            .rows
            .get(session)
            .or_else(|| self.unturned.get(session))
            .cloned();
        let same = before.as_ref().filter(|before| &before.harness == harness);
        // A client's making decides it; raised again, the session stays what it was.
        let origin = match (making, &before) {
            (sessions::event::Making::Again, Some(before)) => before.origin,
            (
                sessions::event::Making::New
                | sessions::event::Making::Again
                | sessions::event::Making::System(_)
                | sessions::event::Making::Aside,
                _,
            ) => SessionOrigin::Made,
        };
        let now = stamp(world);
        if before.is_none() && making == sessions::event::Making::New {
            mark(world, session, Mark::Made(world.wall_millis()));
        }
        let row = Row {
            id: session.clone(),
            harness: harness.clone(),
            cwd: cwd.to_owned(),
            title: same.and_then(|before| before.title.clone()),
            person_title: same.and_then(|before| before.person_title.clone()),
            updated_at: before
                .as_ref()
                .map_or_else(|| now.clone(), |before| before.updated_at.clone()),
            order_at: before
                .as_ref()
                .map_or_else(|| now.clone(), |before| before.order_at.clone()),
            created_at: before
                .as_ref()
                .map_or_else(|| Some(now.clone()), |before| before.created_at.clone()),
            origin,
        };
        if !listed {
            self.unturned.insert(session.clone(), row);
            return;
        }
        self.rows.put(row);
        self.tell_row(world, session, SessionOp::Updated);
    }

    /// A made session's first turn began: it enters the list now, told `created` with this
    /// moment.
    fn first_turn(&mut self, world: &mut World, mut row: Row) {
        let id = row.id.clone();
        mark(world, &id, Mark::Prompted(world.wall_millis()));
        row.updated_at = stamp(world);
        row.order_at.clone_from(&row.updated_at);
        self.rows.put(row);
        self.tell_row(world, &id, SessionOp::Created);
    }

    /// A title the harness gave: kept, and told where the list held another, without moving the
    /// session's moment. A harness says a session's title again each time it is opened, so a
    /// title is no activity; a turn's edges are what move a session in the list.
    fn titled(&mut self, world: &mut World, session: &SessionId, title: &str) {
        mark(world, session, Mark::Titled(title.to_owned()));
        if let Some(row) = self.unturned.get_mut(session) {
            row.title = Some(title.to_owned());
            return;
        }
        let same = self
            .rows
            .get(session)
            .is_none_or(|row| row.title.as_deref() == Some(title));
        if same {
            return;
        }
        self.rows
            .update(session, |row| row.title = Some(title.to_owned()));
        self.tell_row(world, session, SessionOp::Updated);
    }

    /// A turn of a session the index holds ended: the time shown is now, its place stays.
    fn reshow(&mut self, world: &mut World, session: &SessionId) {
        let now = stamp(world);
        if let Some(row) = self.unturned.get_mut(session) {
            row.updated_at = now;
            return;
        }
        if self.rows.get(session).is_none() {
            return;
        }
        self.rows.update(session, |row| row.updated_at = now);
        self.tell_row(world, session, SessionOp::Updated);
    }

    /// The person wrote in a listed session: the moment it shows and its place are now.
    fn restamp(&mut self, world: &mut World, session: &SessionId) {
        if self.rows.get(session).is_none() {
            return;
        }
        let now = stamp(world);
        self.rows.update(session, |row| {
            row.updated_at.clone_from(&now);
            row.order_at = now;
        });
        self.tell_row(world, session, SessionOp::Updated);
    }

    /// The session is gone. One never listed (made, no turn) is told to nobody: no client heard of
    /// it.
    fn deleted(&mut self, world: &mut World, session: &SessionId, harness: &HarnessId, cwd: &str) {
        let unheard = self.unturned.remove(session).is_some();
        self.turns.remove(session);
        self.rows.remove(session);
        if unheard {
            return;
        }
        let at = Where {
            folder: cwd.to_owned(),
            harness: harness.clone(),
        };
        self.tell(world, at, SessionOp::Deleted, session.clone(), None);
    }
}

/// Keeps what the list shows of a session in the store (D5, LXD-051); nothing waits on it.
fn mark(world: &mut World, session: &SessionId, mark: Mark) {
    let call = StoreCall::Mark {
        id: session.clone(),
        mark,
    };
    world.store(call, machine::Waiting::Index(super::Waiting::Marked));
}
