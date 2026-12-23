//! The machine's own component that acts on its screen (`computer.rs`): what the core asks it, and
//! what it says. A permit begun and ended, and nothing else.

use std::collections::BTreeSet;

use localixd_contracts::ext::computer::BundleId;
use localixd_contracts::ids::PermitId;
use localixd_contracts::time::Now;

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
