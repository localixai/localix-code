//! What happened to the prompts of a queue, which counts at once and is written after: a turn
//! ended, a person stopped it, an agent took a prompt or did not, a device was let in no more, a
//! session was deleted; and the store's word on each write.

use localixd_contracts::access::DeviceGrant;
use localixd_contracts::acp::Error;
use localixd_contracts::ext::queue::{PromptKey, Queue, QueueHeldReason};
use localixd_contracts::ids::SessionId;
use localixd_contracts::wire::Count;

use super::decide::{self, Around};
use super::line::Line;
use super::spent::Spent;
use super::step::{Step, Then};
use super::{Event, Queues, Waiting};
use crate::input::StoreAnswer;
use crate::machine::{self, Reply};
use crate::sessions::Event as Sessions;
use crate::sessions::event::Prompted;
use crate::{Level, Log, World};

impl Queues {
    /// `access.toml` holds `grants` now: the prompts of a device let in no more leave, which the
    /// log says.
    pub(crate) fn regranted(&mut self, world: &mut World, grants: &[DeviceGrant]) {
        for (session, line) in &mut self.lines {
            let gone = line.regrant(grants);
            dropped(world, &mut self.spent, session, &gone);
            self.stirred.insert(session.clone());
        }
    }

    /// Something a session said.
    pub(super) fn heard(&mut self, world: &mut World, event: &Sessions) {
        let session = match event {
            Sessions::Ended { session, .. }
            | Sessions::Stopped { session, .. }
            | Sessions::Prompted { session, .. }
            | Sessions::Deleted { session, .. } => session,
            Sessions::Created { .. }
            | Sessions::Turned { .. }
            | Sessions::Titled { .. }
            | Sessions::Offers(_) => return,
        };
        if matches!(event, Sessions::Deleted { .. }) {
            return self.deleted(world, session);
        }
        // Stopped with nothing waiting: what is put before the turn ends stands too.
        if matches!(event, Sessions::Stopped { running: true, .. }) {
            let fresh = self.fresh(world);
            let line = self.lines.entry(session.clone());
            line.or_insert(Line {
                known: true,
                ..fresh
            });
        }
        let Some(line) = self.lines.get_mut(session) else {
            return;
        };
        self.stirred.insert(session.clone());
        match event {
            Sessions::Ended { stop, .. } => line.ended(*stop),
            Sessions::Stopped { .. } => line.stopped(),
            Sessions::Prompted { key, outcome, .. } => {
                let now = world.wall_millis();
                match outcome {
                    Prompted::Taken => {
                        if let Some(item) = line.left(key, true) {
                            self.spent.add(session, &item.key, true, now);
                        }
                    }
                    Prompted::Refused { error, sure } => line.refused(key, error, *sure),
                    Prompted::Halted => line.halted(key),
                    Prompted::NotAllowed => {
                        let gone = line.left(key, false).map(|item| item.key);
                        dropped(world, &mut self.spent, session, gone.as_slice());
                    }
                }
            }
            Sessions::Deleted { .. }
            | Sessions::Created { .. }
            | Sessions::Turned { .. }
            | Sessions::Titled { .. }
            | Sessions::Offers(_) => {}
        }
    }

    /// The session is gone, and its queue in the store with it: who waits is answered so.
    fn deleted(&mut self, world: &mut World, session: &SessionId) {
        self.spent.forget(session);
        let Some(line) = self.let_go(session) else {
            return;
        };
        let queue = Queue {
            prompts: Vec::new(),
            stands: Count::capped(line.stands),
            held: None,
        };
        let error = Error::session_not_found(session.as_str().to_owned());
        fail_all(world, line, &error);
        world.emit(machine::Event::Queue(Event::Changed {
            session: session.clone(),
            queue,
        }));
    }

    /// The store's word on the write in flight of the line `waiting` names.
    pub(super) fn wrote(&mut self, world: &mut World, waiting: &Waiting, reply: &Reply) {
        let session = &waiting.session;
        let Some(line) = self.lines.get_mut(session) else {
            return;
        };
        let of = waiting.number;
        let Some(kept) = (line.writing).take_if(|write| write.number == of) else {
            return;
        };
        self.stirred.insert(session.clone());
        let then = kept.then;
        match (&then, reply) {
            (Then::Known, Reply::Store(StoreAnswer::Record(Some(_))))
            | (_, Reply::Store(StoreAnswer::Done)) => {
                let mut around = Around {
                    session,
                    spent: &mut self.spent,
                    now: world.wall_millis(),
                    free: false,
                    room: 0,
                };
                let unowned = then.unowned();
                decide::done(line, world, &mut around, then);
                // Put by a device let in no more since: it leaves as those before it did.
                if unowned {
                    let gone = line.unowned();
                    dropped(world, &mut self.spent, session, &gone);
                }
            }
            (Then::Known, reply) => {
                let error = if matches!(reply, Reply::Store(StoreAnswer::Record(None))) {
                    Error::session_not_found(session.as_str().to_owned())
                } else {
                    not_kept(world, session, reply)
                };
                if let Some(line) = self.let_go(session) {
                    fail_all(world, line, &error);
                }
            }
            (_, reply) => {
                let error = not_kept(world, session, reply);
                if let Some(from) = then.from() {
                    world.answer(from.conn, from.req, Err(error));
                } else if then.arms() {
                    line.trouble(QueueHeldReason::Error, Some(&error));
                }
            }
        }
    }
}

/// Prompts that left unsent for want of their device's right: their keys are spent and the log
/// says so (S7: never what they said).
fn dropped(world: &mut World, spent: &mut Spent, session: &SessionId, gone: &[PromptKey]) {
    for key in gone {
        spent.add(session, key, false, world.wall_millis());
        world.log(
            Log::new(Level::Warn, "queue.dropped")
                .with("session", session.as_str())
                .with("key", key)
                .with("why", "its device may send it no more"),
        );
    }
}

/// Logs that the store did not keep a write, and says so to who asked.
fn not_kept(world: &mut World, session: &SessionId, reply: &Reply) -> Error {
    world.log(
        Log::new(Level::Warn, "queue.not_kept")
            .with("session", session.as_str())
            .with("error", reply.why()),
    );
    decide::not_kept()
}

/// Answers everyone who waits on a line let go.
fn fail_all(world: &mut World, line: Line, error: &Error) {
    let first = line.writing.and_then(|writing| writing.then.from());
    let rest = line.steps.iter().filter_map(Step::from);
    for from in first.into_iter().chain(rest) {
        world.answer(from.conn, from.req, Err(error.clone()));
    }
}
