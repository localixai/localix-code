//! The Rust client of [localixd](https://github.com/localixai/localix-code/tree/main/localixd), the
//! daemon that runs coding agents on a person's computer: ACP v2 and the daemon's `_ai.localix/*`
//! extension, every type and method written from the daemon's own schemas.
//!
//! - [`find`]: where localixd is, and the PATH its agents are found by;
//! - [`Localixd`]: a connection by way of `localixd acp`, which joins the daemon or starts it;
//! - [`Connection`]: the same over any streams: a typed request and its answer, and what is heard
//!   between;
//! - [`Chat`]: a conversation with an agent: begun or gone on with, spoken to, and listened to until
//!   the agent is done or waits for a person;
//! - [`protocol`]: the protocol itself, and [`handshake`] its greeting, both with no I/O.
//!
//! README.md has an example, which is built with the tests.

pub mod find;
pub mod handshake;
pub mod protocol;

mod chat;
mod connection;
mod failed;
mod lines;
mod program;
mod turn;
mod who;

pub use chat::{Chat, Place};
pub use connection::{Connection, Heard};
pub use failed::{ConnectError, Failed};
pub use program::{Localixd, command};
pub use turn::Outcome;
pub use who::Who;

/// The README's example, built as it stands there.
#[cfg(doctest)]
#[doc = include_str!("../README.md")]
struct Readme;
