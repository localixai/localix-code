//! The sessions' queues: `_ai.localix/queue/put`, `get`, `remove`, `now` and `resume`, and
//! `_ai.localix/queue/changed`. A prompt a person sends while a turn runs waits here, on the
//! machine, and goes when the turn ends, whether or not a client is there; every client shows the
//! one queue it is told and asks for changes.
//!
//! One line a session ([`line`]), each a state machine of its own. The queues reach no agent and no
//! watcher: what is to go, to stop and to be told is an [`Event`] the sessions hear, and what became
//! of it comes back as theirs. Whether a line goes on is decided once a step, after all it raised
//! ([`Queues::settle`], called by the core): on how the session stands then, not on the order in
//! which a turn's end and a put happened to come.
//!
//! `session/prompt` is not queued here: it goes to the agent as it always did, and only counts as a
//! turn that runs. A key it was sent with and one of the queue's are the same to the agent, and the
//! sessions see to it that no key is sent twice (`sessions/prompt_keys.rs`).

mod call;
mod decide;
mod event;
mod heard;
mod item;
mod line;
mod owners;
mod spent;
mod step;
#[cfg(test)]
mod tests;

use std::collections::{BTreeMap, BTreeSet};

use localixd_contracts::access::DeviceGrant;
use localixd_contracts::ids::SessionId;
use localixd_contracts::store::QueueKept;

use self::decide::Around;
use self::item::Item;
use self::line::{Going, Line, Next, Stopping, Writing};
use self::spent::Spent;
use self::step::Then;
use crate::effect::StoreCall;
use crate::machine::{self, Caller, HarnessCaller, Machine, Reply};
use crate::{ConnId, HarnessConn, World};

pub use call::Call;
pub use event::Event;

/// The most bytes every queue holds together (S6).
const ALL_BYTES: usize = 256 * 1024 * 1024;

/// What the queues wait for: the store, on the write `number` of the session's line.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Waiting {
    session: SessionId,
    number: u64,
}

/// Every session's queue.
#[derive(Debug, Default)]
pub struct Queues {
    lines: BTreeMap<SessionId, Line>,
    spent: Spent,
    /// The lines something happened to since they were last settled.
    stirred: BTreeSet<SessionId>,
    /// Whether the daemon took no new turn when they were last settled.
    leaving: bool,
    /// The last write's number.
    writes: u64,
    /// Past the count of stands of every line let go.
    stood: u64,
}

impl Queues {
    /// The queues as the store kept them, each prompt with its device's grant among `grants`:
    /// all of them stand until a person says otherwise. `now` is the wall clock's, in milliseconds.
    #[must_use]
    pub fn new(kept: QueueKept, grants: &[DeviceGrant], now: u64) -> Self {
        let mut lines: BTreeMap<SessionId, Line> = BTreeMap::new();
        for row in kept.rows {
            let grant = grants.iter().find(|grant| grant.device == row.device);
            let line = lines
                .entry(row.session.clone())
                .or_insert_with(|| Line::restarted(now));
            let mut item = Item::kept(row, grant.cloned());
            // Two at one place is a file damaged by hand: neither is lost (S4).
            if line.items.contains_key(&item.place) {
                item.place = line.end(false);
            }
            line.items.insert(item.place, item);
        }
        Self {
            stirred: lines.keys().cloned().collect(),
            lines,
            spent: Spent::new(kept.spent),
            ..Self::default()
        }
    }

    /// A line for a session that has none, its count past any before it: a line counts from the
    /// moment it is made, in milliseconds, and nothing makes one stand once a millisecond, so no
    /// count of an earlier daemon's comes back either.
    fn fresh(&self, world: &World) -> Line {
        Line::new(self.stood.max(world.wall_millis()))
    }

    /// Forgets the line of `session`, its count kept.
    fn let_go(&mut self, session: &SessionId) -> Option<Line> {
        let line = self.lines.remove(session)?;
        self.stood = self.stood.max(line.stands.saturating_add(1));
        Some(line)
    }

    /// Whether a prompt is on its way to its agent, or may be once a write is kept: a daemon that
    /// is to end waits for its word, so it knows whether it went.
    #[must_use]
    pub fn sending(&self) -> bool {
        self.lines.values().any(Line::sending)
    }

    /// Goes on with every line something happened to, once a step and all it raised is over;
    /// whether there was any. `leaving` is that the daemon takes no new turn, `running` whether a
    /// turn of a session runs.
    pub(crate) fn settle(
        &mut self,
        world: &mut World,
        leaving: bool,
        running: impl Fn(&SessionId) -> bool,
    ) -> bool {
        let leaving = leaving || world.shutting_down();
        if std::mem::replace(&mut self.leaving, leaving) && !leaving {
            self.stirred.extend(self.lines.keys().cloned());
        }
        let stirred = std::mem::take(&mut self.stirred);
        for session in &stirred {
            self.go_on(world, session, running(session));
        }
        !stirred.is_empty()
    }

    /// One line: what waits is done in order until something is to be written, then its next
    /// prompt goes when it may.
    fn go_on(&mut self, world: &mut World, session: &SessionId, running: bool) {
        let held: usize = (self.lines.values().flat_map(Line::all))
            .map(|item| item.bytes)
            .sum();
        let Some(line) = self.lines.get_mut(session) else {
            return;
        };
        if let Some(cancel) = line.rush.take()
            && (running || matches!(line.going, Some(Going::Handed(_))))
            && cancel
        {
            line.stopping = Stopping::GoOn;
            world.emit(machine::Event::Queue(Event::Stop(session.clone())));
        }
        while line.writing.is_none() {
            let wrote = if !line.known {
                Some((StoreCall::Get(session.clone()), Then::Known))
            } else if let Some(step) = line.steps.pop_front() {
                let around = Around {
                    session,
                    spent: &mut self.spent,
                    now: world.wall_millis(),
                    free: !running && !self.leaving,
                    room: ALL_BYTES.saturating_sub(held),
                };
                let wrote = decide::run(line, world, &around, step);
                wrote.map(|(write, then)| (StoreCall::SaveQueue(Box::new(write)), then))
            } else {
                match line.next(running, self.leaving) {
                    Next::Arm(key) => {
                        let mut write = step::write(session, world.wall_millis());
                        let place = line.waiting(&key).map_or(0, |item| item.place);
                        write.moved = vec![(key.clone(), place, true)];
                        Some((StoreCall::SaveQueue(Box::new(write)), Then::Armed(key)))
                    }
                    Next::Hand => {
                        hand(world, session, line);
                        None
                    }
                    Next::Rest if line.steps.is_empty() => break,
                    Next::Rest => None,
                }
            };
            if let Some((call, then)) = wrote {
                self.writes = self.writes.saturating_add(1);
                let number = self.writes;
                line.writing = Some(Writing { number, then });
                let session = session.clone();
                world.store(call, machine::Waiting::Queue(Waiting { session, number }));
            }
        }
        line.settled();
        if let Some(queue) = line.news() {
            let session = session.clone();
            world.emit(machine::Event::Queue(Event::Changed { session, queue }));
        }
        if line.idle() {
            self.let_go(session);
        }
    }
}

/// Gives the prompt just marked to the sessions.
fn hand(world: &mut World, session: &SessionId, line: &Line) {
    if let Some(Going::Handed(item)) = &line.going {
        world.emit(machine::Event::Queue(Event::Go {
            session: session.clone(),
            key: item.key.clone(),
            prompt: item.prompt.clone(),
            grant: item.grant.clone(),
        }));
    }
}

impl Machine for Queues {
    type Call = Call;
    type Note = machine::Unfilled;
    type Waiting = Waiting;
    type Due = machine::Unfilled;
    type HarnessCall = machine::Unfilled;
    type HarnessNote = machine::Unfilled;

    fn call(&mut self, world: &mut World, from: Caller, call: Call) {
        self.asked(world, from, call, None);
    }

    fn note(&mut self, _world: &mut World, _conn: ConnId, _note: machine::Unfilled) {}

    fn harness_call(&mut self, _world: &mut World, _from: HarnessCaller, _: machine::Unfilled) {}

    fn harness_note(&mut self, _world: &mut World, _conn: HarnessConn, _: machine::Unfilled) {}

    fn answered(&mut self, world: &mut World, waiting: Waiting, reply: Reply) {
        self.wrote(world, &waiting, &reply);
    }

    fn due(&mut self, _world: &mut World, _due: machine::Unfilled) {}

    fn event(&mut self, world: &mut World, event: &machine::Event) {
        if let machine::Event::Sessions(event) = event {
            self.heard(world, event);
        }
    }

    fn closed(&mut self, _world: &mut World, _conn: ConnId) {}
}
