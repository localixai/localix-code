//! How a permit ends, and what the component says. Every end goes the same way: the caller of a
//! permit not yet begun is refused with the reason, the component is told to end it, and the
//! machine counts as busy until the component confirms the end; confirmed without the machine
//! locked again as it was, or not confirmed before the component went, it must be looked at
//! before anything begins (`check`). A person's touch ends the permit and pauses everything until
//! they unlock the machine by hand. A permit the component still holds from before (a daemon run
//! again) is ended, never resumed.

use localixd_contracts::ext::computer::{COMPUTER_PORT, ComputerReason};
use localixd_contracts::ids::PermitId;

use super::said::refused;
use super::{Component, Computer, ComputerCall, ComputerEvent, Due};
use crate::machine::{self, Event};
use crate::sessions;
use crate::{ConnId, Effect, Level, Log, World};

impl Computer {
    /// Ends the permit, if any, for `reason`.
    pub(super) fn end(&mut self, world: &mut World, reason: ComputerReason) {
        let Some(permit) = self.permit.take() else {
            return;
        };
        world.disarm(&machine::Due::Computer(Due::Start(permit.seq)));
        world.disarm(&machine::Due::Computer(Due::Until(permit.seq)));
        if !permit.began {
            world.answer(permit.from.conn, permit.from.req, Err(refused(reason)));
        }
        world.out.push(Effect::Computer(ComputerCall::End {
            permit: permit.id.clone(),
        }));
        world.log(
            Log::new(Level::Info, "computer.end")
                .with("permit", permit.id.as_str())
                .with("reason", format!("{reason:?}")),
        );
        self.closing = Some(permit.id);
        self.last = Some(reason);
        self.tell(world);
    }

    /// The component's word.
    pub(crate) fn heard(&mut self, world: &mut World, event: ComputerEvent) {
        match event {
            ComputerEvent::Hello(hello) => {
                let ours = hello.version == COMPUTER_PORT
                    && self.user.as_deref() == Some(hello.os_user.as_str());
                if !ours {
                    world.log(
                        Log::new(Level::Warn, "computer.component_refused")
                            .with("version", hello.version),
                    );
                    return self.gone(world);
                }
                if let Some(held) = hello
                    .active
                    .filter(|held| self.permit.as_ref().is_none_or(|p| &p.id != held))
                {
                    world
                        .out
                        .push(Effect::Computer(ComputerCall::End { permit: held }));
                }
                self.component = Some(Component {
                    on: hello.on,
                    locked_on: hello.locked_on,
                    apps: hello.apps,
                });
                if !hello.on {
                    self.end(world, ComputerReason::Off);
                }
                self.tell(world);
            }
            ComputerEvent::Began(id) => self.began(world, &id),
            ComputerEvent::Refused(id) => {
                if self.permit.as_ref().is_some_and(|p| p.id == id && !p.began) {
                    self.end(world, ComputerReason::Component);
                }
            }
            ComputerEvent::Ended { permit, relocked } => self.ended(world, &permit, relocked),
            ComputerEvent::Touched => {
                self.paused = true;
                self.last = Some(ComputerReason::Touched);
                self.end(world, ComputerReason::Touched);
                self.tell(world);
            }
            ComputerEvent::Unlocked => {
                (self.paused, self.check) = (false, false);
                self.tell(world);
            }
            ComputerEvent::Gone => self.gone(world),
        }
    }

    fn began(&mut self, world: &mut World, id: &PermitId) {
        let Some(permit) = self.permit.as_mut().filter(|p| &p.id == id && !p.began) else {
            // Not one this run asked for, or begun already: it is ended, never taken.
            return world
                .out
                .push(Effect::Computer(ComputerCall::End { permit: id.clone() }));
        };
        permit.began = true;
        let (seq, until, from) = (permit.seq, permit.until, permit.from);
        world.disarm(&machine::Due::Computer(Due::Start(seq)));
        world.arm(until, machine::Due::Computer(Due::Until(seq)));
        self.answer_began(world, from);
        self.tell(world);
    }

    fn ended(&mut self, world: &mut World, id: &PermitId, relocked: bool) {
        if self.permit.as_ref().is_some_and(|p| &p.id == id) {
            self.end(world, ComputerReason::Component);
        }
        if self.closing.as_ref() == Some(id) {
            self.closing = None;
            if !relocked {
                self.check = true;
                self.last = Some(ComputerReason::Check);
            }
            self.tell(world);
        }
    }

    /// The component went, or was not let in: nothing begins, and a permit it had is ended
    /// unconfirmed.
    fn gone(&mut self, world: &mut World) {
        self.component = None;
        self.end(world, ComputerReason::Unavailable);
        if self.closing.take().is_some() {
            self.check = true;
            self.last = Some(ComputerReason::Check);
        }
        self.tell(world);
    }

    /// A session's turn began or ended: its tool calls' permits go with it.
    pub(crate) fn event(&mut self, world: &mut World, event: &Event) {
        let Event::Sessions(sessions::Event::Turned { session, shown, .. }) = event else {
            return;
        };
        let running = !matches!(shown.state, localixd_contracts::meta::TurnState::Idle);
        let turn = self.turns.entry(session.clone()).or_default();
        if running && !turn.running {
            turn.count = turn.count.saturating_add(1);
        }
        turn.running = running;
        if !running {
            self.turns.remove(session);
            self.used.retain(|(of, _, _)| of != session);
            if self.permit.as_ref().is_some_and(|p| &p.session == session) {
                self.end(world, ComputerReason::TurnEnded);
            }
        }
    }

    /// A connection left: it hears nothing more, and its permit ends.
    pub(crate) fn closed(&mut self, world: &mut World, conn: ConnId) {
        self.listeners.remove(&conn);
        if self.permit.as_ref().is_some_and(|p| p.from.conn == conn) {
            self.end(world, ComputerReason::Left);
        }
    }

    /// The grants changed: a permit whose device may no longer hold it ends.
    pub(crate) fn regranted(&mut self, world: &mut World, place: Option<&super::Place>) {
        let Some(permit) = &self.permit else {
            return;
        };
        let grant = world
            .peers()
            .get(permit.from.conn)
            .map(|peer| peer.grant().clone());
        let holds = grant.is_some_and(|grant| {
            grant.device == permit.device && super::begin::may_hold(&grant, permit.locked, place)
        });
        if !holds {
            self.end(world, ComputerReason::Regranted);
        }
    }

    /// The session a permit is for, to check it against new grants.
    pub(crate) fn permit_session(&self) -> Option<&localixd_contracts::ids::SessionId> {
        self.permit.as_ref().map(|p| &p.session)
    }

    /// A permit's start deadline or its last moment.
    pub(crate) fn due(&mut self, world: &mut World, due: Due) {
        let (Due::Start(seq) | Due::Until(seq)) = due;
        if self.permit.as_ref().is_some_and(|p| p.seq == seq) {
            self.end(world, ComputerReason::Expired);
        }
    }
}
