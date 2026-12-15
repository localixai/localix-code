//! Using the computer from a turn (`_ai.localix/computer/*`, LXD-043): the decision and the
//! permit, never the act. Acting on the screen is the machine's own component's, a separate
//! local program reached through the system port ([`ComputerCall`] out, [`ComputerEvent`] in);
//! the core only lets it begin one permit for one tool call of one running turn, and ends it.
//! There is no call to unlock anything, here or in the port.
//!
//! Off by default, and every condition at once (`begin.rs`): the client and the daemon agree on
//! the computer protocol; the device's grant allows `computer.use` (and `computer.locked` for
//! the locked mode), which no built-in grant does; the component is let in (its protocol, and the
//! OS user the daemon runs as, set by the shell: none set, none let in), says the owner turned
//! the mode on and approved the app; the session's turn runs, its tool call had no permit, no
//! other permit is active, and no person touched the machine since. A permit lives in memory
//! only (D5): a daemon run again, a client back, a call sent again never bring one back. It ends
//! with its turn, its caller leaving, a narrowed grant, its moment, a stop, the component's word,
//! or a person's touch, which pauses everything until they unlock the machine by hand (`ends.rs`).
//! The log keeps a reason, ids and the app's bundle id, never what is on the screen (S7).

mod begin;
mod ends;
mod said;

use std::collections::{BTreeMap, BTreeSet};

use localixd_contracts::ext::computer::{
    BundleId, ComputerBeginParams, ComputerEndParams, ComputerReason, ComputerStatusParams,
    ToolCallRef,
};
use localixd_contracts::ids::{DeviceId, PermitId, SessionId};
use localixd_contracts::time::Now;
use serde_json::Value;

use crate::ConnId;
use crate::access::touches::{Touched, Touches};
use crate::files::given;
use crate::machine::Caller;
use crate::route::{Family, Parsed, params};

/// What the core asks the machine's component. Nothing else: no unlock, no input, no capture.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ComputerCall {
    /// Begin a permit: the app, whether the machine stays locked, until when at the latest.
    Begin {
        /// The permit.
        permit: PermitId,
        /// The app.
        app: BundleId,
        /// The locked mode.
        locked: bool,
        /// Its last moment, on the core's clock.
        until: Now,
    },
    /// End a permit: stop acting, lock the machine again if it was locked, and say so.
    End {
        /// The permit.
        permit: PermitId,
    },
}

/// What the machine's component says: who it is, its word on a permit, and a person's touch.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ComputerEvent {
    /// It is there, and what the owner set on this machine.
    Hello(Box<ComponentHello>),
    /// A permit began.
    Began(PermitId),
    /// It would not begin a permit.
    Refused(PermitId),
    /// A permit ended; `relocked` when the machine is locked again as it was.
    Ended {
        /// The permit.
        permit: PermitId,
        /// Whether the machine is locked again as it was.
        relocked: bool,
    },
    /// A person's keyboard or pointer.
    Touched,
    /// The person unlocked the machine by hand, as the system confirmed.
    Unlocked,
    /// It is gone.
    Gone,
}

/// The component's first word.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ComponentHello {
    /// Its protocol: only [`COMPUTER_PORT`](localixd_contracts::ext::computer::COMPUTER_PORT)
    /// is let in.
    pub version: u32,
    /// The OS user whose session it serves.
    pub os_user: String,
    /// Whether the owner turned using the computer on here.
    pub on: bool,
    /// Whether the owner turned on the locked mode too.
    pub locked_on: bool,
    /// The apps the owner approved.
    pub apps: BTreeSet<BundleId>,
    /// A permit it still holds from before, which is ended, never resumed.
    pub active: Option<PermitId>,
}

/// A client's request of the computer.
#[derive(Debug, PartialEq)]
pub enum Call {
    /// `_ai.localix/computer/status`.
    Status(ComputerStatusParams),
    /// `_ai.localix/computer/begin`.
    Begin(ComputerBeginParams),
    /// `_ai.localix/computer/end`.
    End(ComputerEndParams),
}

impl Call {
    /// The session a call names: a begin's.
    #[must_use]
    pub const fn session(&self) -> Option<&SessionId> {
        match self {
            Self::Begin(asked) => Some(&asked.session_id),
            Self::Status(_) | Self::End(_) => None,
        }
    }
}

impl Family for Call {
    fn parse(method: &str, given: Value) -> Parsed<Self> {
        let given = self::given(given);
        Parsed::Mine(match method {
            "_ai.localix/computer/status" => params(given).map(Self::Status),
            "_ai.localix/computer/begin" => params(given).map(Self::Begin),
            "_ai.localix/computer/end" => params(given).map(Self::End),
            _ => return Parsed::Other(given),
        })
    }

    fn method(&self) -> &'static str {
        match self {
            Self::Status(_) => "_ai.localix/computer/status",
            Self::Begin(_) => "_ai.localix/computer/begin",
            Self::End(_) => "_ai.localix/computer/end",
        }
    }
}

/// Decided in the family, against the session's folder and harness and the computer grants.
impl Touches for Call {
    fn touches(&self) -> Touched<'_> {
        Touched::NOTHING
    }
}

/// What is due: a permit's start deadline, and its last moment.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Due {
    /// The component did not say the permit began.
    Start(u32),
    /// The permit's moment passed.
    Until(u32),
}

/// A live session as `begin` checks it: its folder and harness.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Place {
    /// Its folder.
    pub cwd: String,
    /// Its harness.
    pub harness: localixd_contracts::ids::HarnessId,
}

/// The component let in.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Component {
    on: bool,
    locked_on: bool,
    apps: BTreeSet<BundleId>,
}

/// One permit, begun or not yet.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Permit {
    id: PermitId,
    seq: u32,
    from: Caller,
    device: DeviceId,
    session: SessionId,
    locked: bool,
    until: Now,
    began: bool,
}

/// A session's turns, as their edges came.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
struct Turn {
    count: u64,
    running: bool,
}

/// Using the computer on this machine.
#[derive(Debug, Default)]
pub struct Computer {
    /// The OS user the daemon runs as; none: no component is let in.
    user: Option<String>,
    component: Option<Component>,
    permit: Option<Permit>,
    /// A permit ended here whose end the component has not confirmed.
    closing: Option<PermitId>,
    /// A person touched the machine: nothing begins until they unlock it by hand.
    paused: bool,
    /// The last end was not confirmed locked again: someone must look at the machine.
    check: bool,
    /// Why the last permit ended, or why it is paused or must be checked.
    last: Option<ComputerReason>,
    /// The tool calls of each running turn that had a permit.
    used: BTreeSet<(SessionId, u64, ToolCallRef)>,
    turns: BTreeMap<SessionId, Turn>,
    /// The connections that agreed on the computer protocol: only they are told of it.
    listeners: BTreeSet<ConnId>,
    seq: u32,
}

impl Computer {
    /// Using the computer for the OS user the daemon runs as: the one user whose session's
    /// component is let in.
    #[must_use]
    pub fn for_user(user: String) -> Self {
        Self {
            user: Some(user),
            ..Self::default()
        }
    }
}
