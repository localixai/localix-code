//! The relay between a person's devices (docs/RELAY.md), as rules with no I/O: who is admitted
//! (an access token's claims, then a signed proof of the device's key bound to the relay's origin
//! and to the token), which machines of an account are on the link, how a client's stream is
//! paired with a machine's, when a socket is due a ping or is silent, and how fast a device may
//! send; which devices an account's trust log holds and how an entry joins it; a page's tickets;
//! the invites a machine holds for guests; how a machine admits its clients, and the account's
//! computers kept beside its links.
//! Time comes in as a `Moment` of the relay's own clock, or a `Timestamp` of the wall clock a
//! token is judged by; randomness as bytes (LS-CORE-3).
//! The relay carries ciphertext only: nothing here reads a stream's frames.
#![no_std]

extern crate alloc;

mod account;
mod admission;
mod bucket;
mod close;
mod computer;
mod crypto;
mod enroll;
mod enroll_bounds;
mod hello;
mod ids;
mod liveness;
mod pairing;
mod proof;
mod registry;
mod streams;
mod ticket;
mod time;
mod trust;

pub use account::{ClientId, Sub, Timestamp};
pub use admission::{Address, KeyRefresh, Policy, Refusal, TokenClaims};
pub use bucket::{Bucket, Pace, Rate};
pub use close::{Close, Passed, restart_delay};
pub use computer::{Admission, ClientWord, Computer, Platform, gives_way};
pub use crypto::Crypto;
pub use enroll::{CancelReason, Ending, EnrollRules, Enrollment, Rid, Stage, StepRefused, later};
pub use enroll_bounds::Bounds;
pub use hello::{BadHello, Hello};
pub use ids::{ConnId, DeviceId, StreamId};
pub use liveness::{Due, Liveness, Timing};
pub use pairing::{NAMEPLATES_MOST, Nameplate, guest_key};
pub use proof::{Challenge, Challenged, PROOF_DOMAIN, Proven, proof_message};
pub use registry::{Arrival, Handles, Left, Limits, MachineView, Registry};
pub use streams::{Refused, Route};
pub use ticket::{Bearer, Purpose, TICKET_SECS, TICKETS_MOST, TicketRefusal, Tickets, ticket_life};
pub use time::{Moment, Span};
pub use trust::{
    Body, Change, DEVICES_MOST, DeviceEntry, DeviceRecord, ENTRY_MOST, EnrollKey, Entry, KeyId,
    KeyRecord, LOG_MOST, LogField, LogRefusal, LogState, LogText, OPEN_KEYS_MOST, PLATFORMS,
    TRUST_DOMAIN, Unsigned,
};
