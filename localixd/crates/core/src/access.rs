//! Access: the gate every client request passes before its family runs (S1), the asks put to the
//! devices that manage devices while a call is pending ([`desk`]), the `_meta` boundary between
//! clients and harnesses (D4, [`boundary`]), the daemon's own folder (no session in it), and the
//! bound on pending calls (S6). A device's grant is read anew at every call, so a grant replaced
//! through [`World::regrant`] counts at once.
//!
//! The gate ([`Access::gate`]) reads a call's method row (`contracts::protocol`) and what the call
//! touches ([`touches::Touches`]), and says pass, refuse, or hold: a call that names a session
//! access does not know waits for the store's record of it, one that names a folder waits for
//! the folder's real path (S2: a link is decided by where it points), and one whose grant says
//! ask waits for a manager's answer. A pending call ends in [`Event::Released`], which the core turns into the
//! family's run or the refusal.

use std::collections::{BTreeMap, BTreeSet};
use std::time::Duration;

use localixd_contracts::access::{
    ASK_TIMEOUT_SECONDS, AskTarget, Capability, PathFlavor, RefusalReason,
};
use localixd_contracts::acp::Error;
use localixd_contracts::ids::{DeviceId, SessionId};
use localixd_contracts::protocol::{AGENT_ACCESS_V2, EXTENSION_ACCESS, MethodAccess, Target, row};

use crate::lru::Lru;
use crate::machine::{self, Caller};
use crate::{ConnId, ReadCall, StoreCall, World, route};

mod address;
mod again;
mod desk;
pub mod devices;
mod gate;
mod kept;
mod machine_impl;
mod may;
mod said;
pub mod touches;
mod unread;

pub use address::reaches_this_machine;
pub use desk::{ACCESS_ASK, HELD_PER_CONNECTION};
use desk::{Held, Stage, Step};
pub use gate::{Need, Reach, allows, decision_for, needs_of, reaches_here};
pub use may::need_of;
pub(crate) use may::{may_list, may_read};
pub use said::refusal;
pub(crate) use said::{internal, internal_details, invalid, invalid_reason, refused};
use touches::Touches as _;

/// A client's request of access and devices: `_ai.localix/devices/*` ([`devices`]).
pub use devices::Call;

/// A call the gate holds, by access's own number.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct HoldId(u64);

impl HoldId {
    /// Access's number for a pending call.
    #[must_use]
    pub const fn new(id: u64) -> Self {
        Self(id)
    }
}

/// What the gate says of one request.
#[derive(Debug, PartialEq)]
pub enum Gate {
    /// Its family may run it now.
    Pass,
    /// It is answered with this error, and nothing runs.
    Refuse(Error),
    /// It waits; access raises [`Event::Released`] when it may run or is refused.
    Hold(HoldId),
}

/// What access waits for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Waiting {
    /// A manager's answer to `_ai.localix/access/ask` for a pending call.
    Asked {
        /// The pending call.
        hold: HoldId,
        /// The manager asked.
        conn: ConnId,
    },
    /// The store's record of the session a pending call names.
    Looked(HoldId),
    /// The real path of the folder a pending call names.
    Real(HoldId),
    /// The devices' keeper's answer to a devices call.
    Devices(devices::Waiting),
}

/// What access keeps due.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Due {
    /// The moment a pending call's ask is given up on.
    Ask(HoldId),
}

/// What access tells the core and the other machines.
#[derive(Debug, Clone, PartialEq)]
pub enum Event {
    /// The owner is asked about this caller's call, which may wait long: none sent after it need
    /// wait for it.
    Asked(Caller),
    /// A pending call may run (`Ok`) or is answered with the error.
    Released {
        /// The pending call.
        hold: HoldId,
        /// Whether it runs, and the real path of the folder it was allowed in, when it names one:
        /// what the family works in, or refuses.
        verdict: Result<Option<String>, Error>,
    },
}

/// What access starts from, as the shell read it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Settings {
    /// The daemon's own folder by its real path: no session starts or works in it.
    pub home: Option<String>,
    /// How this machine writes a path (the edge's word, R6): what a folder a call names is
    /// read as.
    pub paths: PathFlavor,
    /// How long an asked call waits for a manager (`access.toml`'s `ask_timeout_seconds`).
    pub ask_timeout: Duration,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            home: None,
            paths: PathFlavor::Posix,
            ask_timeout: Duration::from_secs(u64::from(ASK_TIMEOUT_SECONDS)),
        }
    }
}

/// How many known session places access caches at once (S6): past it, the least recently used
/// is dropped and read again from the store if named later.
pub(super) const PLACES_MOST: usize = 4096;

/// Access's machine.
#[derive(Debug)]
pub struct Access {
    home: Option<String>,
    ask_timeout: Duration,
    /// The folder and harness of each session the daemon made or looked up.
    places: Lru<SessionId, AskTarget>,
    /// The connection each system session is of: any other knows no such session (LXD-062).
    owners: BTreeMap<SessionId, ConnId>,
    /// Capabilities a manager allowed for the rest of a connection, while its grant decides them
    /// as it did then.
    allowed: BTreeMap<ConnId, BTreeSet<Capability>>,
    held: BTreeMap<HoldId, Held>,
    next_hold: u64,
}

impl Default for Access {
    fn default() -> Self {
        Self::new(Settings::default())
    }
}

impl Access {
    /// Access as `settings` say.
    #[must_use]
    pub fn new(settings: Settings) -> Self {
        let Settings {
            home,
            paths,
            ask_timeout,
        } = settings;
        Self {
            home: home.as_deref().and_then(|home| paths.normal(home)),
            ask_timeout,
            places: Lru::default(),
            owners: BTreeMap::new(),
            allowed: BTreeMap::new(),
            held: BTreeMap::new(),
            next_hold: 0,
        }
    }

    /// Decides whether `call` from `from` runs: by its method's row, what it touches, and the
    /// connection's grant now.
    pub fn gate(&mut self, world: &mut World, from: Caller, call: &route::Call) -> Gate {
        let method = call.method();
        let ours = || EXTENSION_ACCESS.iter().find_map(|group| row(group, method));
        let Some(needed) = row(AGENT_ACCESS_V2, method).or_else(ours) else {
            // Every method a family claims has a row (`tests/route.rs`); one without is a bug of
            // ours, refused rather than let through.
            return Gate::Refuse(
                Error::internal_error().data(format!("no access row for {method}")),
            );
        };
        let touched = call.touches();
        if let Some(session) = touched.session {
            let owner = self.owners.get(&SessionId::new(session.to_owned()));
            if owner.is_some_and(|owner| *owner != from.conn) {
                return Gate::Refuse(Error::session_not_found(session.to_owned()));
            }
        }
        let Some(peer) = world.peers().get(from.conn) else {
            return Gate::Refuse(refusal(RefusalReason::Revoked, None));
        };
        // An application's own dialog is this machine's: another device is told there is none.
        if let Some(session) = touched.session
            && peer.grant().device != DeviceId::local()
            && world.asides.contains(&SessionId::new(session.to_owned()))
        {
            return Gate::Refuse(Error::session_not_found(session.to_owned()));
        }
        let (capability, target) = match needed {
            // A device with no role here is told so, not that this one call is not granted (A2).
            MethodAccess::Needs(capability, _) if peer.grant().has_no_role() => {
                return Gate::Refuse(refusal(RefusalReason::NoRole, Some(capability)));
            }
            MethodAccess::Needs(capability, target) => (capability, target),
            MethodAccess::Free(_) => return Gate::Pass,
            // One device's method: its identity decides, no grant can widen it.
            MethodAccess::Only(device, _) if peer.grant().device.as_str() == device => {
                return Gate::Pass;
            }
            MethodAccess::Only(..) => {
                return Gate::Refuse(refusal(RefusalReason::NotGranted, None));
            }
        };
        let picked = match touched.picked(target, world.pool().default_harness()) {
            Ok(picked) => picked,
            Err(error) => return Gate::Refuse(error),
        };
        let reach = Reach::of(&touched, picked).reading(world.paths);
        if self.full(from.conn) {
            return Gate::Refuse(
                Error::internal_error()
                    .data("too many calls of this connection wait for the owner's answer"),
            );
        }
        self.next_hold = self.next_hold.saturating_add(1);
        let hold = HoldId::new(self.next_hold);
        let pending = Held {
            from,
            method,
            folder: None,
            stage: Stage::Looking {
                capability,
                target,
                reach,
                looked: false,
            },
        };
        match self.look(world, hold, pending) {
            // Nothing was waited for, so no folder was read.
            Some(Ok(_)) => Gate::Pass,
            Some(Err(error)) => Gate::Refuse(error),
            None => Gate::Hold(hold),
        }
    }

    /// A call whose needs are not known yet: known once the session it names is, asked of the
    /// store when access does not know it.
    fn look(&mut self, world: &mut World, hold: HoldId, pending: Held) -> Step {
        let Stage::Looking {
            capability,
            target,
            reach,
            looked,
        } = &pending.stage
        else {
            return self.advance(world, hold, pending);
        };
        // `session/options` is a new session's call that may ask of one there is.
        let names_session = matches!(
            target,
            Target::Session | Target::Open | Target::Option | Target::New
        );
        if let Some(id) = &reach.session {
            self.places.touch(id);
        }
        let place = reach.session.as_ref().and_then(|id| self.places.get(id));
        if names_session
            && !*looked
            && place.is_none()
            && let Some(id) = &reach.session
        {
            let waiting = machine::Waiting::Access(Waiting::Looked(hold));
            world.store(StoreCall::Get(id.clone()), waiting);
            self.held.insert(hold, pending);
            return None;
        }
        if let Some(folder) = reach.unread(*target) {
            if let Some(peer) = world.peers().get(pending.from.conn)
                && let Some(needed) =
                    unread::refused(peer.grant(), (*capability, *target), reach, folder)
            {
                let device = peer.grant().device.clone();
                let error = Self::not_granted(world, &device, pending.method, needed);
                return Some(Err(error));
            }
            let read = ReadCall::Folder(folder.to_owned());
            world.read(read, machine::Waiting::Access(Waiting::Real(hold)));
            self.held.insert(hold, pending);
            return None;
        }
        let needs = match needs_of(*capability, *target, reach, place, self.home.as_deref()) {
            Ok(needs) => needs,
            Err(error) => return Some(Err(error)),
        };
        let pending = Held {
            folder: reach.decided(*target).map(str::to_owned),
            stage: Stage::Asking {
                needs,
                next: 0,
                offered: BTreeMap::new(),
            },
            ..pending
        };
        self.advance(world, hold, pending)
    }

    /// Raises how a pending call went on, once it has.
    fn release(world: &mut World, hold: HoldId, step: Step) {
        if let Some(verdict) = step {
            world.emit(machine::Event::Access(Event::Released { hold, verdict }));
        }
    }
}
