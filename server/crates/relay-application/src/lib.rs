//! The relay's use cases over ports (docs/RELAY.md): a connection admitted by its access token,
//! read against the issuer's keys kept in memory and read again on a key it does not know, at
//! most once per gap; its device's proof checked; and presence, stream pairing and byte budgets
//! kept behind one lock each, so every socket's task sees one registry; the trust logs, an entry
//! taken by the domain's rules and written by compare-and-swap; enrollment's steps; the account's
//! computers, a row per machine that outlives its link; and the pages' origins and tickets. Time,
//! randomness, keys, signatures and the logs' store come in through ports (LS-CORE-3,
//! LS-CORE-4); nothing here does I/O.

mod computers;
mod enrolling;
mod gate;
mod keys;
mod pages;
mod ports;
mod presence;
mod trust;

pub use computers::Computers;
pub use enrolling::{Asked, Cancelling, Changed, Enrolling};
pub use gate::{Admitted, Gate, GateConfig, GatePorts};
pub use pages::{NoTicket, Pages};
pub use ports::{
    Appended, Clock, Entropy, IssuerKey, IssuerKeys, KeysTaken, Place, StoreCall, StoreDown, Ticks,
    TokenRead, TokenReader, TrustStore, ready,
};
pub use presence::Presence;
pub use trust::{NotTaken, PAGE_MOST, Page, Taken, TrustLog};
