//! Localix Code's session service (docs/SESSION.md) as rules with no I/O: where a sign-in returns
//! and what its outcome says, the flow kept between the browser's two visits, the claims of the
//! issuer's ID token and logout token judged against the flow and the clock, a session's life
//! (idle and maximum), the profile it keeps and what a page may ask the relay for. Time comes in as
//! a `Timestamp`, randomness as values (LS-CORE-3); nothing here reads a token's signature.
#![no_std]

extern crate alloc;

mod account;
mod claims;
mod flow;
mod profile;
mod session;
mod signin;
mod ticket;
mod time;

pub use account::{Account, SessionId, Sid, Sub};
pub use claims::{IdClaims, IdRefusal, LogoutClaims, LogoutRefusal, LogoutTarget};
pub use flow::Flow;
pub use profile::Profile;
pub use session::{Life, Session};
pub use signin::{Outcome, Provider, ReturnPath, SignInAsk};
pub use ticket::{DeviceId, Purpose};
pub use time::{Seconds, Timestamp};
