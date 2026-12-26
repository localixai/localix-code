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
//! - `ask`, with the feature of that name: one question of the application's own, in no list;
//! - [`protocol`]: the protocol itself, and [`handshake`] its greeting, both with no I/O.
//!
//! All but [`find`] are the feature `client`, which is on unless it is turned off; `all` adds every
//! method there is. README.md has an example, which is built with the tests.

pub mod find;
#[cfg(feature = "client")]
pub mod handshake;
#[cfg(feature = "client")]
pub mod protocol;

#[cfg(feature = "ask")]
mod ask;
#[cfg(feature = "client")]
mod chat;
#[cfg(feature = "client")]
mod connection;
#[cfg(feature = "client")]
mod failed;
#[cfg(feature = "client")]
mod lines;
#[cfg(feature = "client")]
mod program;
#[cfg(feature = "client")]
mod turn;
#[cfg(feature = "client")]
mod who;

#[cfg(feature = "ask")]
pub use ask::{Model, NoAnswer, Picture, Question, Talk, Told, ask, last_model, models, projects};
#[cfg(feature = "client")]
pub use chat::{Chat, Place};
#[cfg(feature = "client")]
pub use connection::{Connection, Heard};
#[cfg(feature = "client")]
pub use failed::{ConnectError, Failed};
#[cfg(feature = "client")]
pub use program::{Localixd, command};
#[cfg(feature = "client")]
pub use turn::Outcome;
#[cfg(feature = "client")]
pub use who::Who;

/// The README's example, built as it stands there.
#[cfg(all(doctest, feature = "client"))]
#[doc = include_str!("../README.md")]
struct Readme;
