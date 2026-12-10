//! The relay as this daemon uses it (`docs/link.md`): the admission every socket passes
//! ([`admit`]), and the relay's client side ([`client`]): the account's other machines listed,
//! and a local client carried to one ([`pipe`]), each over a connection the relay carries and
//! cannot read ([`connect`]), to the key the account's trust log holds (`crate::trust`).

mod admit;
mod client;
mod connect;
mod pipe;

pub(crate) use admit::{Admission, dial_to};
pub use client::{Machines, MachinesSetup};
pub(crate) use pipe::{first_line, refuse};
