//! Using the computer from a turn (`_ai.localix/computer/*`, LXD-043): an agent's tool call
//! working an approved app of this machine's own session, while the person is away and, in
//! the locked mode, while the screen stays locked. Off by default: every condition must hold at
//! once, and an explicit no wins.
//!
//! - the device's grant allows `computer.use`, and `computer.locked` for the locked mode; no
//!   built-in grant allows either, the owner's included (`access.toml` grants them);
//! - the machine's own component (a separate local program, never the network daemon) is there,
//!   speaks [`COMPUTER_PORT`], and says the owner turned the mode on and approved the app;
//! - the client and the daemon agree on [`COMPUTER_PROTOCOL`]: a client that does not name it is
//!   refused, and is told nothing of the computer;
//! - the call names a session whose turn runs now, and a tool call of that turn not used before;
//! - no other permit is active on the machine, and no person touched it since the last one.
//!
//! A permit is for one tool call, for at most [`PERMIT_MOST_MS`], and only in memory: a lost
//! connection, a daemon run again, a client asking again never brings one back. It ends with the
//! turn, the caller leaving, a narrowed grant, its moment, a stop, or the component's word; a
//! person's keyboard or pointer ends it and pauses the mode until they unlock the machine by
//! hand. Nothing here unlocks anything: there is no such call.

use serde::{Deserialize, Serialize};

use crate::ids::{PermitId, SessionId};
use crate::time::Timestamp;
use crate::wire::{Meta, Open, Variant, Whole, chars_within, present, text};

/// The computer protocol a client and the daemon must both speak.
pub const COMPUTER_PROTOCOL: u64 = 1;

/// A computer protocol's number as the wire carries it.
pub type Version = Whole<0, 4_294_967_295>;
/// The protocol the machine's own component must speak; any other is not let in.
pub const COMPUTER_PORT: u32 = 1;
/// The longest a permit lasts, in milliseconds.
pub const PERMIT_MOST_MS: u64 = 60_000;
/// How long the component has to say a permit began, in milliseconds.
pub const START_WITHIN_MS: u64 = 5_000;
/// The daemon's own code: using the computer was refused (`data`: [`ComputerRefusal`]).
pub const COMPUTER_REFUSED: i32 = -32014;

fn bundle(text: &str) -> Option<&str> {
    let fits =
        (text.bytes()).all(|byte| byte.is_ascii_alphanumeric() || byte == b'.' || byte == b'-');
    (fits && chars_within(text, 3, 255) && text.contains('.')).then_some(text)
}

text!(
    /// An app by its bundle id (`com.example.App`): 3 to 255 of `A-Z`, `a-z`, `0-9`, `.` and
    /// `-`, with a dot.
    BundleId,
    "a bundle id (3 to 255 of A-Z, a-z, 0-9, . and -, with a dot)",
    bundle
);

fn tool_call(text: &str) -> Option<&str> {
    chars_within(text, 1, 256).then_some(text)
}

text!(
    /// The id of one tool call of a turn, as the agent named it (1 to 256 characters).
    ToolCallRef,
    "a tool call id (1 to 256 characters)",
    tool_call
);

/// Where using the computer stands on this machine.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ComputerState {
    /// The machine's component is not there, or speaks another protocol: nothing can start.
    Unavailable,
    /// The owner has not turned it on here.
    Off,
    /// On, nothing active: a permitted call may start.
    Ready,
    /// A permit is active.
    Active,
    /// A person touched the machine: nothing starts until they unlock it by hand.
    Paused,
    /// The last permit ended without the component saying the machine is locked again: someone
    /// must look at the machine before anything starts.
    Check,
}

impl Variant for ComputerState {}

/// Why using the computer was refused, or a permit ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ComputerReason {
    /// The client named another computer protocol.
    Version,
    /// The device's grant does not allow it.
    NotGranted,
    /// The machine's component is not there.
    Unavailable,
    /// The owner has not turned it on, or not the locked mode.
    Off,
    /// The app is not one the owner approved.
    App,
    /// No turn of that session runs now.
    NoTurn,
    /// That tool call already had a permit.
    Repeated,
    /// Another permit is active on this machine.
    Busy,
    /// A person touched the machine: unlock it by hand first.
    Paused,
    /// The machine must be looked at first.
    Check,
    /// The component did not begin in time, or the permit's moment passed.
    Expired,
    /// The component refused or ended it.
    Component,
    /// Stopped by a client.
    Stopped,
    /// The turn ended.
    TurnEnded,
    /// The caller left.
    Left,
    /// The grants changed.
    Regranted,
    /// A person's keyboard or pointer.
    Touched,
}

impl Variant for ComputerReason {}

/// The `data` of a [`COMPUTER_REFUSED`] error.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct ComputerRefusal {
    /// Why.
    pub reason: Open<ComputerReason>,
}

/// `_ai.localix/computer/status`'s params: the protocol the client speaks.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct ComputerStatusParams {
    /// The client's computer protocol.
    pub version: Version,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// Where using the computer stands, as `status` answers and `computer/changed` tells it. Says
/// nothing of the screen, the app's content or what the agent does.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[serde(rename_all = "camelCase")]
pub struct ComputerStatus {
    /// The daemon's computer protocol.
    pub version: Version,
    /// Where it stands.
    pub state: Open<ComputerState>,
    /// Whether the owner turned on the locked mode too.
    pub locked: bool,
    /// The active permit, while one is.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub permit_id: Option<PermitId>,
    /// Why the last permit ended, or why it is paused or must be checked.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<Open<ComputerReason>>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/computer/begin`'s params: one tool call of a running turn asks to use an app.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[serde(rename_all = "camelCase")]
pub struct ComputerBeginParams {
    /// The client's computer protocol.
    pub version: Version,
    /// The session whose turn runs.
    pub session_id: SessionId,
    /// The tool call of that turn.
    pub tool_call_id: ToolCallRef,
    /// The app.
    pub app: BundleId,
    /// Whether the machine is to stay locked meanwhile (the locked mode).
    pub locked: bool,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/computer/begin`'s result: the permit, once the component began it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[serde(rename_all = "camelCase")]
pub struct ComputerBeginResult {
    /// The permit.
    pub permit_id: PermitId,
    /// When it ends at the latest.
    pub until: Timestamp,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/computer/end`'s params: a client stops a permit.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[serde(rename_all = "camelCase")]
pub struct ComputerEndParams {
    /// The client's computer protocol.
    pub version: Version,
    /// The permit.
    pub permit_id: PermitId,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

crate::wire::objects!(
    ComputerRefusal,
    ComputerStatusParams,
    ComputerStatus,
    ComputerBeginParams,
    ComputerBeginResult,
    ComputerEndParams,
);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_bundle_id_is_letters_digits_dots_and_dashes_with_a_dot() {
        for good in ["com.example.App", "a.b", "org.x-y.Z9"] {
            assert!(BundleId::try_from(good.to_owned()).is_ok(), "{good}");
        }
        for bad in ["", "ab", "nodot", "com.ex ample", "com/x.y", "é.com"] {
            assert!(BundleId::try_from(bad.to_owned()).is_err(), "{bad}");
        }
    }
}
