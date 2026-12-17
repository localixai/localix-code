//! Remote access on this machine (`docs/link.md`, "Remote access"): whether the machine holds a
//! link to the relay while it is signed in, turned on and off on the machine itself
//! (`localixd remote on|off`, `_ai.localix/remote/set` from a local client), and what that link is
//! doing, in words a screen can say. Both ride on the sign-in's snapshot
//! (`_ai.localix/auth/status`, `_ai.localix/auth/changed`), so one notification tells a client
//! all a computer's card shows.

use serde::{Deserialize, Serialize};

use crate::wire::{Meta, Variant, present};

/// Whether remote access is on: a machine signed in with it off holds no link, and the account's
/// other devices see it in their list as off.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RemoteState {
    /// The machine links to the relay while signed in.
    On,
    /// It does not (the default until the person turns it on).
    Off,
}

impl Variant for RemoteState {}

/// What the link to the relay is doing now.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum LinkState {
    /// The link is open: the account's devices reach this machine.
    Connected,
    /// The link is open, but the relay never says which of its streams are the account's (a
    /// relay older than that word), so no device is let in by account: only devices let in
    /// before, or by an invite, reach this machine until the relay is updated.
    AccountUnsupported,
    /// The link is being dialled, or dialled again after it dropped.
    Connecting,
    /// No link is held: remote access is off, the machine is signed out, or the relay refused it
    /// (the snapshot's `problem` says why, when there is something to do).
    Offline,
}

impl Variant for LinkState {}

/// `_ai.localix/remote/set`'s params: turn remote access on or off. Only a client on this machine
/// may (the socket, or the embedded bridge): a device that came through the relay would end its
/// own way in.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct RemoteSetParams {
    /// On or off.
    pub on: bool,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

crate::wire::objects!(RemoteSetParams,);
