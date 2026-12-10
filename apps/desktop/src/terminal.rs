//! Terminal sessions and their tabs. Every terminal is one of localixd's
//! (`_ai.localix/terminals/*`, `localixd/docs/terminals.md`): the daemon runs its program, keeps
//! its screen and reads what the program says of itself, on this machine or another. A
//! [`Session`] is what the app holds of one: the frames and the rest the daemon tells, for agents
//! to read and wait on and for the window's native terminal view to draw through
//! `surface::Surface`, and what is this viewer's alone (what the person has seen, an offer beside
//! the prompt). The connection to the daemon and the contract's types are `daemon`.

pub mod daemon;
mod front;
mod session;
mod status;

pub use front::named;
pub use session::{DEFAULT_WAIT, Ended, Opening, Session, Since, Until, View};
pub use status::{Asks, Doing, Status};

/// The grid a terminal panel shows: a terminal session is this size.
pub const COLUMNS: u16 = 120;
pub const ROWS: u16 = 40;
