//! The session service's use cases (docs/SESSION.md) over ports it owns: the store of flows and
//! sessions (`SessionStore`, with a lease that holds one session's refresh token while it is
//! exchanged), the issuer, the relay, the clock, randomness, digests and the sealer. Nothing here
//! does I/O; the adapters do, and the interface turns each outcome into an answer.

mod ending;
mod page;
mod ports;
mod service;
mod signin;
mod tokens;
mod upstream;

#[cfg(test)]
mod testkit;
#[cfg(test)]
mod testkit_upstream;

pub use page::{SessionView, TicketAnswer};
pub use ports::{
    Clock, CookieDigest, Digests, Lease, LeaseResult, NoEvents, Randomness, Revoked, Sealer,
    SessionEvents, SessionStore, Settled, StoreCall, StoreDown,
};
pub use service::{Ports, Refusal, SessionService, Settings};
pub use signin::{CallbackAsk, Landing, Started};
pub use tokens::Audience;
pub use upstream::{
    AuthorizeAsk, Issuer, Listed, Refreshed, Relay, Relayed, TokenFailure, Tokens, UpstreamCall,
    UserInfo,
};
