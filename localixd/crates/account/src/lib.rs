//! The daemon's sign-in with the person's Localix Account, as a sans-IO state machine (layer 1, P1;
//! `docs/account.md`). The daemon is the one holder of the sign-in on a machine: it speaks OpenID
//! Connect to the issuer (discovery, RFC 6749's authorization code with PKCE, RFC 7636 `S256`,
//! through a loopback redirect, RFC 8252; or the device grant, RFC 8628), proves its own key on
//! every request that makes or uses its grant (DPoP, RFC 9449, `dpop.rs`), checks the ID token,
//! reads the account's profile at the UserInfo endpoint, keeps the refresh token in `account.json`
//! and the access token in memory, refreshes it before it ends, and revokes it at sign-out (RFC
//! 7009). Beside its own access token it keeps the relay's, asked with the relay as the
//! refresh's `resource` (RFC 8707), for the link and the relay's client.
//!
//! [`Account::on`] takes an [`Input`] at a [`Now`] and pushes [`Effect`]s; the shell sends the
//! requests, opens the loopback port, writes the file and arms one timer at
//! [`Account::next_due`]. Every secret of an attempt comes from the [`Seed`] the shell gives, so
//! a simulation replays exactly (V2).
//!
//! [`Now`]: localixd_contracts::time::Now

mod attempt;
mod browser;
pub mod dpop;
mod form;
mod io;
pub mod jwt;
mod machine;
pub mod oidc;
pub mod picture;
pub mod profile;
mod relay;
mod renewal;
mod requests;
pub mod secrets;
mod session;
mod sign_out;
mod steps;
mod stored;

pub use io::{
    Answer, CallId, Effect, HttpId, Input, Page, PageId, Refusal, Request, Response, Seed, Settings,
};
pub use machine::Account;
pub use stored::{Stored, VERSION};
