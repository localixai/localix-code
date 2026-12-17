//! The link to the relay, layer 1 and sans-IO (AGENTS.md R2): the machine side of the relay's
//! protocol `localix-relay/1` (`docs/link.md`) as a state machine, sockets left to
//! `localixd-transport`.
//!
//! What it decides: when to dial (at [`Link::start`] and after a drop), the backoff that
//! doubles to 30 s taken at random from its second half (the seed is an input, V2), the dial
//! given up after 10 s, the link dropped after 60 s heard nothing ([`LINK_SILENCE`]), the one
//! spare kept ahead and when not to dial it again, `{"open": "<id>"}` turned into a stream to
//! open, the relay's restart (dialled again when it said) and a newer link of the device (left
//! to it), and `link.status.json`'s state ([`status`]). The relay's text frames are read and
//! written in [`frames`]. Every wait is a due moment ([`Link::next_due`], E5); the shell arms one
//! timer for it and feeds [`Input::Due`].
//!
//! What the shell owns: when the account's relay token comes or goes (a new [`Link`], or a
//! stop), each dial's admission (the token, the device's proof) and the hello, and each stream's
//! frames once adopted.

mod backoff;
pub mod frames;
mod io;
mod machine;
pub mod status;
mod streams;
mod url;

pub use io::{
    Control, DIAL_TIMEOUT, DialFailure, DialId, Effect, Input, LINK_SILENCE, Report, Settings,
    StreamEvent, StreamKey, Target,
};
pub use machine::{Link, NO_ANSWER, PROTOCOL_REFUSED, RESTARTING};
pub use streams::SPARE_SEGMENT;
pub use url::{StreamId, StreamIdError};
