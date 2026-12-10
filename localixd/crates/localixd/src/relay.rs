//! The relay as this daemon uses it (`docs/link.md`): the admission every socket passes
//! ([`admit`]), and the relay's client side ([`client`]): the account's other machines listed,
//! one paired by its code ([`pairing`]), its key pinned ([`pins`]), and a local client carried to
//! a paired one ([`pipe`]), each over a connection the relay carries and cannot read
//! ([`connect`]).

mod admit;
mod client;
mod connect;
mod pairing;
pub(crate) mod pins;
mod pipe;

pub(crate) use admit::{Admission, dial_to};
pub use client::{Machines, MachinesSetup};
pub(crate) use pipe::{first_line, refuse};
