//! `localix-channels/1` (`docs/channels.md`): many channels, each a conversation with one service
//! of the machine, inside one end-to-end encrypted stream. Sans-IO (P1): the caller opens and
//! seals records, carries them over its socket, and runs the services; this crate keeps each
//! channel's life and credit, turns a record's plaintext into events, and chooses what the next
//! record carries (control first, then interactive channels before bulk ones, one frame each in
//! turn). [`message`] is the `messages` discipline's codec.

mod dialled;
mod endpoint;
mod error;
mod frame;
mod frame_parse;
pub mod message;
mod receive;
mod schedule;
mod session;

pub use dialled::{ACP, Dialled, Heard, Unanswered};
pub use endpoint::{Delivered, Discipline, Endpoint};
pub use error::{Protocol, Refused};
pub use frame::{Frame, Kind};
pub use session::{Class, Event, Role, Session};

/// The most a record's body holds: a sealed frame is at most 65 536 bytes on the wire, its tag 16
/// of them and its flags 1 (`docs/channels.md`, "Records").
pub const RECORD_PLAINTEXT: usize = 65_519;
/// The most one `DATA` frame carries.
pub const DATA_MOST: usize = 16_384;
/// The credit each direction of each channel starts with.
pub const INITIAL_WINDOW: u32 = 262_144;
/// The most channels open on a stream at once, both sides' together.
pub const CHANNELS_MOST: usize = 256;

/// A channel's id: odd for the device's, even for the machine's, 0 for the stream itself.
pub type ChannelId = u32;
