//! A permit asked for (`_ai.localix/computer/begin`), checked in a fixed order, each failure with
//! its own reason and nothing begun: the protocol, the device's grants (`computer.use`, and
//! `computer.locked` for the locked mode, and `sessions.prompt` in the session's folder and
//! harness, so only a device that may drive the turn asks for it), the component and what the
//! owner turned on, a pause or a check outstanding, the app, the session's running turn, another
//! permit, the tool call used before. What passes is asked of the component, which has
//! [`START_WITHIN_MS`] to say it began; only then is the caller answered.

use std::time::Duration;

use localixd_contracts::access::{Capability, DeviceGrant};
use localixd_contracts::ext::computer::{
    COMPUTER_PROTOCOL, ComputerBeginParams, ComputerReason, PERMIT_MOST_MS, START_WITHIN_MS,
};
use localixd_contracts::ids::PermitId;

use super::said::refused;
use super::{Computer, ComputerCall, Due, Permit, Place};
use crate::machine::{self, Caller};
use crate::{Effect, Level, Log, World};

/// Whether `grant` allows `capability` outright (`ask` is no), in a session's place if named.
pub(super) fn allows(grant: &DeviceGrant, capability: Capability, place: Option<&Place>) -> bool {
    let (folder, harness) = (place.map(|p| p.cwd.as_str()), place.map(|p| &p.harness));
    crate::access::allows(grant, capability, folder, harness)
}

/// Whether `grant` may hold a permit of this kind for a turn in `place`.
pub(super) fn may_hold(grant: &DeviceGrant, locked: bool, place: Option<&Place>) -> bool {
    allows(grant, Capability::ComputerUse, None)
        && (!locked || allows(grant, Capability::ComputerLocked, None))
        && place.is_some_and(|place| allows(grant, Capability::SessionsPrompt, Some(place)))
}

impl Computer {
    /// Checks a begin and asks the component, or refuses it with its reason.
    pub(super) fn begin(
        &mut self,
        world: &mut World,
        from: Caller,
        asked: ComputerBeginParams,
        place: Option<&Place>,
    ) {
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
        if let Err(reason) = self.check(&grant, &asked, place) {
            world.log(
                Log::new(Level::Info, "computer.refused")
                    .with("reason", format!("{reason:?}"))
                    .with("device", grant.device.as_str()),
            );
            return world.answer(from.conn, from.req, Err(refused(reason)));
        }
        let turn = self
            .turns
            .get(&asked.session_id)
            .map_or(0, |turn| turn.count);
        self.used
            .insert((asked.session_id.clone(), turn, asked.tool_call_id.clone()));
        self.seq = self.seq.wrapping_add(1);
        let id = PermitId::new(format!("c-{:016x}", world.random()));
        let now = world.now();
        let until = now.after(Duration::from_millis(PERMIT_MOST_MS));
        world.arm(
            now.after(Duration::from_millis(START_WITHIN_MS)),
            machine::Due::Computer(Due::Start(self.seq)),
        );
        let call = ComputerCall::Begin {
            permit: id.clone(),
            app: asked.app.clone(),
            locked: asked.locked,
            until,
        };
        world.out.push(Effect::Computer(call));
        world.log(
            Log::new(Level::Info, "computer.begin")
                .with("permit", id.as_str())
                .with("device", grant.device.as_str())
                .with("session", asked.session_id.as_str())
                .with("app", asked.app.as_str()),
        );
        self.permit = Some(Permit {
            id,
            seq: self.seq,
            from,
            device: grant.device,
            session: asked.session_id,
            locked: asked.locked,
            until,
            began: false,
        });
    }

    /// The first condition a begin fails, in order.
    fn check(
        &self,
        grant: &DeviceGrant,
        asked: &ComputerBeginParams,
        place: Option<&Place>,
    ) -> Result<(), ComputerReason> {
        if !may_hold(grant, asked.locked, place) {
            return Err(ComputerReason::NotGranted);
        }
        let Some(component) = &self.component else {
            return Err(ComputerReason::Unavailable);
        };
        if !component.on || (asked.locked && !component.locked_on) {
            return Err(ComputerReason::Off);
        }
        if self.paused {
            return Err(ComputerReason::Paused);
        }
        if self.check {
            return Err(ComputerReason::Check);
        }
        if !component.apps.contains(&asked.app) {
            return Err(ComputerReason::App);
        }
        let Some(turn) = self
            .turns
            .get(&asked.session_id)
            .filter(|turn| turn.running)
        else {
            return Err(ComputerReason::NoTurn);
        };
        if self.permit.is_some() || self.closing.is_some() {
            return Err(ComputerReason::Busy);
        }
        let key = (
            asked.session_id.clone(),
            turn.count,
            asked.tool_call_id.clone(),
        );
        if self.used.contains(&key) {
            return Err(ComputerReason::Repeated);
        }
        Ok(())
    }
}
