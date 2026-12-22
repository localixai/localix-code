//! Calls pending while the owner is asked: when a device's grant says to ask about a capability,
//! its call waits while every other connected device whose grant allows `devices.manage` is asked
//! (`_ai.localix/access/ask`). The first answer wins and the others are withdrawn; a manager that
//! says `initialize` meanwhile is asked too; the asking device is never asked, even on another of
//! its connections. Past the timeout the call is refused, and so it is when nobody may answer.

use std::collections::BTreeMap;

use localixd_contracts::access::{
    AccessAnswer, AccessAskParams, AskedFor, Capability, Decision, DeviceGrant, RefusalReason,
};
use localixd_contracts::acp::Error;
use localixd_contracts::frame::AskId;
use localixd_contracts::ids::DeviceId;
use localixd_contracts::protocol::Target;

use super::gate::{Need, Reach, decision_for};
use super::said::{refusal, refused};
use super::{Access, Due, Event, HoldId, Waiting};
use crate::machine::{self, Caller};
use crate::{ConnId, Level, Log, Peer, World};

/// The method a manager is asked on.
pub const ACCESS_ASK: &str = "_ai.localix/access/ask";

/// How many of one connection's calls may wait for the owner at once (S6): one more is refused,
/// so a client cannot fill the managers' screens or the daemon's memory with asks.
pub const HELD_PER_CONNECTION: usize = 64;

/// One call that waits.
#[derive(Debug)]
pub(super) struct Held {
    pub(super) from: Caller,
    pub(super) method: &'static str,
    /// The real path of the folder it names, once read: what its needs were decided on.
    pub(super) folder: Option<String>,
    pub(super) stage: Stage,
}

/// What a pending call waits for.
#[derive(Debug)]
pub(super) enum Stage {
    /// The store's record of the session it names, before its needs are known.
    Looking {
        capability: Capability,
        target: Target,
        reach: Reach,
        looked: bool,
    },
    /// Its needs are known; the `next` one is asked of the managers.
    Asking {
        needs: Vec<Need>,
        next: usize,
        offered: BTreeMap<ConnId, AskId>,
    },
}

/// How a pending call went on: through, with the folder it was allowed in, refused, or still
/// waiting.
pub(super) type Step = Option<Result<Option<String>, Error>>;

/// Whether `peer` may answer an ask of `asking`'s: it said `initialize` advertising the
/// extension (`_ai.localix/access/ask` is ours, and a plain client is not sent it), it is another
/// device, and its grant allows managing devices now, unasked.
fn manages(peer: &Peer, asking: &DeviceId) -> bool {
    peer.speaks_extension() && &peer.grant().device != asking && peer.may(Capability::DevicesManage)
}

impl Access {
    /// Whether `conn` already has as many calls waiting as it may.
    pub(super) fn full(&self, conn: ConnId) -> bool {
        self.held
            .values()
            .filter(|pending| pending.from.conn == conn)
            .count()
            >= HELD_PER_CONNECTION
    }

    /// The refusal of `method` to `device` for want of `capability`, logged.
    pub(crate) fn not_granted(
        world: &mut World,
        device: &DeviceId,
        method: &'static str,
        capability: Capability,
    ) -> Error {
        world.log(
            Log::new(Level::Info, "access.refused")
                .with("device", device)
                .with("method", method)
                .with("capability", capability.as_str()),
        );
        refused(capability)
    }

    /// Takes a pending call's needs from `next` on: each allowed one passes, a refused one ends it,
    /// one to ask is put to the managers and the call waits (kept under `hold`).
    pub(super) fn advance(&mut self, world: &mut World, hold: HoldId, mut pending: Held) -> Step {
        let Stage::Asking {
            needs,
            next,
            offered,
        } = &mut pending.stage
        else {
            self.held.insert(hold, pending);
            return None;
        };
        let Some(peer) = world.peers().get(pending.from.conn) else {
            return Some(Err(refusal(RefusalReason::Revoked, None)));
        };
        let allowed = self.allowed.get(&pending.from.conn);
        let decide = |need: &Need| {
            let allowed = allowed.is_some_and(|set| set.contains(&need.capability));
            decision_for(peer.grant(), need, allowed)
        };
        while (needs.get(*next)).is_some_and(|need| decide(need) == Decision::Allow) {
            *next += 1;
        }
        let Some(need) = needs.get(*next) else {
            return Some(Ok(pending.folder));
        };
        let denied = decide(need) == Decision::Deny;
        let grant = peer.grant().clone();
        if denied {
            let error = Self::not_granted(world, &grant.device, pending.method, need.capability);
            return Some(Err(error));
        }
        let params = ask_params(&grant, need, pending.method);
        let managers = (world.peers()).matching(|peer| manages(peer, &grant.device));
        if managers.is_empty() {
            return Some(Err(refusal(
                RefusalReason::NobodyToAsk,
                Some(need.capability),
            )));
        }
        let Ok(params) = world.serialized(&params) else {
            return Some(Err(Error::internal_error()));
        };
        for conn in managers {
            let waiting = machine::Waiting::Access(Waiting::Asked { hold, conn });
            let ask = world.ask_client(conn, ACCESS_ASK, params.clone(), waiting);
            offered.insert(conn, ask);
        }
        world.arm(
            world.now().after(self.ask_timeout),
            machine::Due::Access(Due::Ask(hold)),
        );
        world.emit(machine::Event::Access(Event::Asked(pending.from)));
        self.held.insert(hold, pending);
        None
    }

    /// Puts the asks still open to `conn`, which has just said `initialize`, if it manages
    /// devices.
    pub(super) fn offer(&mut self, world: &mut World, conn: ConnId) {
        let Some(peer) = world.peers().get(conn).cloned() else {
            return;
        };
        for (hold, pending) in &mut self.held {
            let Stage::Asking {
                needs,
                next,
                offered,
            } = &mut pending.stage
            else {
                continue;
            };
            let (Some(need), Some(from)) = (needs.get(*next), world.peers().get(pending.from.conn))
            else {
                continue;
            };
            let asking = from.grant();
            if offered.contains_key(&conn) || !manages(&peer, &asking.device) {
                continue;
            }
            let params = ask_params(asking, need, pending.method);
            let Ok(params) = world.serialized(&params) else {
                continue;
            };
            let waiting = machine::Waiting::Access(Waiting::Asked { hold: *hold, conn });
            let ask = world.ask_client(conn, ACCESS_ASK, params, waiting);
            offered.insert(conn, ask);
        }
    }

    /// A manager's answer (or its failure) to the ask of `hold` it was sent: the first answer
    /// wins and ends the round; a failure only takes that manager's copy back, and the call
    /// keeps waiting for another. So does the answer of a device that manages devices no more.
    /// A yes is decided on the asking device's grant as it is now: where that denies what was
    /// asked, or a need passed before it, the call is refused and nothing of the yes is kept.
    pub(super) fn heard(
        &mut self,
        world: &mut World,
        hold: HoldId,
        conn: ConnId,
        answer: Option<AccessAnswer>,
    ) -> Option<Step> {
        let mut pending = self.held.remove(&hold)?;
        let Stage::Asking {
            needs,
            next,
            offered,
        } = &mut pending.stage
        else {
            self.held.insert(hold, pending);
            return None;
        };
        offered.remove(&conn);
        let asking = peer_device(world, pending.from.conn);
        let answers = |peer: &Peer| manages(peer, &asking);
        let still = world.peers().get(conn).is_some_and(answers);
        let Some(answer) = answer.filter(|_| still) else {
            self.held.insert(hold, pending);
            return None;
        };
        let capability = needs.get(*next).map(|need| need.capability)?;
        Self::end_round(world, hold, &mut pending, outcome_of(answer));
        let step = match answer {
            AccessAnswer::Deny => Some(Err(refusal(RefusalReason::Denied, Some(capability)))),
            AccessAnswer::Once | AccessAnswer::Session | AccessAnswer::Always => {
                if let Some(error) = Self::denied_since(world, &pending) {
                    return Some(Some(Err(error)));
                }
                if answer != AccessAnswer::Once {
                    // "Session" and "always" hold for the connection at once; "always" is also
                    // kept in `access.toml` by the keeper, for the device's next connections.
                    self.allowed
                        .entry(pending.from.conn)
                        .or_default()
                        .insert(capability);
                }
                if answer == AccessAnswer::Always {
                    let device = peer_device(world, pending.from.conn);
                    super::kept::keep(world, device, capability);
                }
                if let Stage::Asking { next, .. } = &mut pending.stage {
                    *next += 1;
                }
                self.advance(world, hold, pending)
            }
        };
        Some(step)
    }

    /// The refusal of `pending` when its device's grant denies, by now, the need just asked or one
    /// passed before it: a grant may change while an ask is on a manager's screen. The needs after
    /// it are decided as they are reached (`advance`).
    fn denied_since(world: &mut World, pending: &Held) -> Option<Error> {
        let Stage::Asking { needs, next, .. } = &pending.stage else {
            return None;
        };
        let grant = world.peers().get(pending.from.conn)?.grant();
        let denied = (needs.iter().take(next.saturating_add(1)))
            .find(|need| decision_for(grant, need, false) == Decision::Deny)?;
        let device = grant.device.clone();
        let error = Self::not_granted(world, &device, pending.method, denied.capability);
        Some(error)
    }

    /// The grant of `conn` becomes `now`, in place of `was`: a manager's yes for the rest of the
    /// connection answered `was`, so it goes with each decision `now` makes otherwise, and a
    /// capability put back to ask is asked about at its next use.
    pub(crate) fn regranted(&mut self, conn: ConnId, was: &DeviceGrant, now: &DeviceGrant) {
        if let Some(allowed) = self.allowed.get_mut(&conn) {
            allowed
                .retain(|&capability| was.decisions.of(capability) == now.decisions.of(capability));
        }
    }

    /// Ends the round of `pending`: every copy still out is withdrawn, its timeout disarmed, and
    /// how it ended logged.
    pub(super) fn end_round(world: &mut World, hold: HoldId, pending: &mut Held, outcome: &str) {
        let Stage::Asking {
            needs,
            next,
            offered,
        } = &mut pending.stage
        else {
            return;
        };
        for (conn, ask) in std::mem::take(offered) {
            world.withdraw(conn, ask);
        }
        world.disarm(&machine::Due::Access(Due::Ask(hold)));
        let capability = needs.get(*next).map_or("", |need| need.capability.as_str());
        world.log(
            Log::new(Level::Info, "access.asked")
                .with("device", peer_device(world, pending.from.conn))
                .with("capability", capability)
                .with("outcome", outcome),
        );
    }
}

/// How an ask ended, as the log says it.
const fn outcome_of(answer: AccessAnswer) -> &'static str {
    match answer {
        AccessAnswer::Once => "once",
        AccessAnswer::Session => "session",
        AccessAnswer::Always => "always",
        AccessAnswer::Deny => "deny",
    }
}

/// What a manager is asked about one need of `asking`'s call.
fn ask_params(asking: &DeviceGrant, need: &Need, method: &str) -> AccessAskParams {
    AccessAskParams {
        device: AskedFor {
            id: asking.device.clone(),
            name: asking.name.clone(),
        },
        capability: need.capability.into(),
        target: need.target.clone(),
        method: method.to_owned(),
        meta: None,
    }
}

fn peer_device(world: &World, conn: ConnId) -> DeviceId {
    world
        .peers()
        .get(conn)
        .map_or_else(DeviceId::local, |peer| peer.grant().device.clone())
}
