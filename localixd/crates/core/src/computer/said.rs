//! What the computer family says: its refusals, where it stands (`status`, `computer/changed`),
//! the permit begun, and a stop. A client hears of it only once it named the computer protocol;
//! a device that may not use the computer is told the state, never a permit's id. Nothing here
//! says anything of the screen.

use localixd_contracts::access::{Capability, DeviceGrant};
use localixd_contracts::acp::Error;
use localixd_contracts::ext::computer::{
    COMPUTER_PROTOCOL, COMPUTER_REFUSED, ComputerBeginResult, ComputerEndParams, ComputerReason,
    ComputerRefusal, ComputerState, ComputerStatus, ComputerStatusParams, Version,
};
use localixd_contracts::ext::notifications::{ComputerChangedNote, Notify};
use localixd_contracts::time::Timestamp;
use localixd_contracts::wire::Open;

use super::begin::allows;
use super::{Call, Computer, Place};
use crate::machine::Caller;
use crate::{ConnId, World};

/// [`COMPUTER_REFUSED`] with its reason.
pub(super) fn refused(reason: ComputerReason) -> Error {
    let data = serde_json::to_value(ComputerRefusal {
        reason: Open::Known(reason),
    })
    .unwrap_or_default();
    Error::new(
        COMPUTER_REFUSED,
        "using the computer was refused".to_owned(),
    )
    .data(data)
}

impl Computer {
    /// Where it stands.
    fn state(&self) -> ComputerState {
        match (&self.component, &self.permit, &self.closing) {
            (_, Some(_), _) | (_, _, Some(_)) => ComputerState::Active,
            _ if self.paused => ComputerState::Paused,
            _ if self.check => ComputerState::Check,
            (None, None, None) => ComputerState::Unavailable,
            (Some(component), None, None) if !component.on => ComputerState::Off,
            (Some(_), None, None) => ComputerState::Ready,
        }
    }

    /// Where it stands, as `grant` may hear it.
    fn status(&self, grant: &DeviceGrant) -> ComputerStatus {
        let permit_id = (self.permit.as_ref())
            .filter(|_| allows(grant, Capability::ComputerUse, None))
            .map(|permit| permit.id.clone());
        ComputerStatus {
            version: Version::constant::<COMPUTER_PROTOCOL>(),
            state: Open::Known(self.state()),
            locked: self.component.as_ref().is_some_and(|c| c.on && c.locked_on),
            permit_id,
            reason: self.last.map(Open::Known),
            meta: None,
        }
    }

    /// `computer/changed` to every connection that named the computer protocol.
    pub(super) fn tell(&self, world: &mut World) {
        let hearers: Vec<(ConnId, DeviceGrant)> = (self.listeners.iter())
            .filter_map(|conn| {
                world
                    .peers()
                    .get(*conn)
                    .map(|peer| (*conn, peer.grant().clone()))
            })
            .collect();
        for (conn, grant) in hearers {
            if let Ok(params) = world.serialized(&self.status(&grant)) {
                world.notify(conn, ComputerChangedNote::NAME, params);
            }
        }
    }

    /// The caller of a permit the component began is answered with it.
    pub(super) fn answer_began(&self, world: &mut World, from: Caller) {
        let Some(permit) = &self.permit else {
            return;
        };
        let left = permit
            .until
            .as_millis()
            .saturating_sub(world.now().as_millis());
        let until = Timestamp::from_unix_millis(world.wall_millis().saturating_add(left));
        match until {
            Some(until) => {
                let began = ComputerBeginResult {
                    permit_id: permit.id.clone(),
                    until,
                    meta: None,
                };
                world.answer_with(from.conn, from.req, &began);
            }
            None => world.answer(from.conn, from.req, Err(refused(ComputerReason::Component))),
        }
    }

    /// A client's call: where it stands, a begin, or a stop.
    pub fn call(&mut self, world: &mut World, from: Caller, call: Call, place: Option<&Place>) {
        match call {
            Call::Status(asked) => self.answer_status(world, from, &asked),
            Call::Begin(asked) => self.begin(world, from, asked, place),
            Call::End(asked) => self.stop(world, from, &asked),
        }
    }

    fn answer_status(&mut self, world: &mut World, from: Caller, asked: &ComputerStatusParams) {
        if asked.version.get() != COMPUTER_PROTOCOL {
            return world.answer(from.conn, from.req, Err(refused(ComputerReason::Version)));
        }
        self.listeners.insert(from.conn);
        if let Some(grant) = world
            .peers()
            .get(from.conn)
            .map(|peer| peer.grant().clone())
        {
            world.answer_with(from.conn, from.req, &self.status(&grant));
        }
    }

    /// A stop: by a device that may use the computer; a permit not its own, or none, is
    /// answered with where it stands, as nothing to stop.
    fn stop(&mut self, world: &mut World, from: Caller, asked: &ComputerEndParams) {
        if asked.version.get() != COMPUTER_PROTOCOL {
            return world.answer(from.conn, from.req, Err(refused(ComputerReason::Version)));
        }
        self.listeners.insert(from.conn);
        let Some(grant) = world
            .peers()
            .get(from.conn)
            .map(|peer| peer.grant().clone())
        else {
            return;
        };
        if !allows(&grant, Capability::ComputerUse, None) {
            return world.answer(
                from.conn,
                from.req,
                Err(refused(ComputerReason::NotGranted)),
            );
        }
        if self
            .permit
            .as_ref()
            .is_some_and(|p| p.id == asked.permit_id)
        {
            self.end(world, ComputerReason::Stopped);
        }
        world.answer_with(from.conn, from.req, &self.status(&grant));
    }
}
