//! The relay as this daemon uses it (`docs/link.md`): the admission every socket passes
//! ([`admit`]), and the relay's client side ([`client`]): the account's other machines listed,
//! and a local client carried to one ([`pipe`]), each over a connection the relay carries and
//! cannot read ([`connect`]), to the key the account's trust log holds (`crate::trust`).

mod admit;
mod client;
mod connect;
mod pipe;
mod width;

pub(crate) use admit::{Admission, dial_to};
pub use client::{Machines, MachinesSetup};
pub(crate) use pipe::{first_line, refuse};

/// What a caller that needs the relay is told while it is off.
pub(crate) const RELAY_OFF: &str = "the relay is off ([relay] enabled = false in daemon.toml)";

/// What the relay's 401 says: the account's token is not one it takes.
pub(crate) const TOKEN_REFUSED: &str = "the relay refused the account's token (401)";
