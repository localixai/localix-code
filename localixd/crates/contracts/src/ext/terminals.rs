//! Terminals the daemon keeps open (`_ai.localix/terminals/*`): a program in a pseudo-terminal of
//! its own on this machine, which clients open, attach to from any device, type into, resize and
//! close. The daemon does not know what runs in one; what to run is the [`TerminalSource`]: a
//! harness's own interactive command, a harness's terminal sign-in, or the person's shell; a
//! closed kind (P3) in what a client sends, open in what it reads (`OpenKind`, D3). Output is bytes, numbered by their place in the terminal's whole output (a
//! byte's `seq`), kept in a bounded buffer a client attaching later reads from its cursor (S6).

use serde::{Deserialize, Serialize};

use crate::ids::{HarnessId, TerminalId};
use crate::wire::{Base64, Count, Meta, OpenKind, SafeInt, Tagged, Whole, present};

/// A terminal's width or height, in cells.
pub type Cells = Whole<1, 1000>;

/// What a terminal runs.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum TerminalSource {
    /// The harness's own interactive command (its definition's `terminal`), in the folder.
    Harness {
        /// The harness.
        harness_id: HarnessId,
    },
    /// The program of one of the harness's terminal sign-in methods (`authMethods`).
    SignIn {
        /// The harness.
        harness_id: HarnessId,
        /// The method, by its id.
        method_id: String,
    },
    /// The person's own shell, in the folder (`terminals.shell`, S1).
    Shell,
}

impl Tagged for TerminalSource {
    const TAG: &'static str = "kind";
    const KINDS: &'static [&'static str] = &["harness", "signIn", "shell"];
}

/// A request's source, closed: a kind this build does not know is refused with `-32602`, and the
/// reason names the field (ACP: forward compatibility does not make request parameters
/// permissive).
fn source_named<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<TerminalSource, D::Error> {
    TerminalSource::deserialize(deserializer)
        .map_err(|error| serde::de::Error::custom(format_args!("source: {error}")))
}

impl TerminalSource {
    /// The harness it runs, when it runs one.
    #[must_use]
    pub const fn harness(&self) -> Option<&HarnessId> {
        match self {
            Self::Harness { harness_id } | Self::SignIn { harness_id, .. } => Some(harness_id),
            Self::Shell => None,
        }
    }
}

/// `_ai.localix/terminals/open`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalsOpenParams {
    /// What it runs.
    #[serde(deserialize_with = "source_named")]
    pub source: TerminalSource,
    /// The folder it runs in: absolute, a folder that exists (S2).
    pub cwd: String,
    /// Its width.
    pub cols: Cells,
    /// Its height.
    pub rows: Cells,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/terminals/open`'s result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalsOpenResult {
    /// The terminal.
    #[serde(rename = "terminalId")]
    pub terminal_id: TerminalId,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// How a terminal's program ended: its exit code, or the signal that ended it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalEnd {
    /// Its exit code, when it exited.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub code: Option<SafeInt>,
    /// The signal that ended it, when one did.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub signal: Option<SafeInt>,
}

/// One open terminal, as `_ai.localix/terminals/list` gives it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalEntry {
    /// The terminal.
    #[serde(rename = "terminalId")]
    pub terminal_id: TerminalId,
    /// What it runs; a kind a newer daemon added is read and kept (D3).
    pub source: OpenKind<TerminalSource>,
    /// The folder it runs in, by its real path.
    pub cwd: String,
    /// Its width.
    pub cols: Cells,
    /// Its height.
    pub rows: Cells,
    /// The `seq` its next output byte will have: how much it has written.
    pub cursor: Count,
    /// How its program ended; absent while it runs. An ended terminal stays until it is closed,
    /// so its last output can still be read.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub exited: Option<TerminalEnd>,
}

/// `_ai.localix/terminals/list`'s result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalsListResult {
    /// Every open terminal this device may reach, oldest first.
    pub terminals: Vec<TerminalEntry>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// Params that name one terminal (`detach`, `close`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalRef {
    /// The terminal.
    #[serde(rename = "terminalId")]
    pub terminal_id: TerminalId,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/terminals/attach`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalsAttachParams {
    /// The terminal.
    #[serde(rename = "terminalId")]
    pub terminal_id: TerminalId,
    /// The `seq` of the first byte the client has not seen; absent: everything kept.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub cursor: Option<Count>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/terminals/attach`'s result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalsAttachResult {
    /// The `seq` the output sent to this connection starts at: the kept bytes from there follow
    /// as `_ai.localix/terminals/output`, then the live output.
    pub cursor: Count,
    /// Whether bytes from the cursor asked for (or from the first, when none) are no longer kept.
    pub truncated: bool,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/terminals/input`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalsInputParams {
    /// The terminal.
    #[serde(rename = "terminalId")]
    pub terminal_id: TerminalId,
    /// The bytes typed, base64.
    pub data: Base64,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/terminals/resize`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalsResizeParams {
    /// The terminal.
    #[serde(rename = "terminalId")]
    pub terminal_id: TerminalId,
    /// Its new width.
    pub cols: Cells,
    /// Its new height.
    pub rows: Cells,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/terminals/output`: bytes a terminal wrote, to each connection attached.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalOutput {
    /// The terminal.
    #[serde(rename = "terminalId")]
    pub terminal_id: TerminalId,
    /// The `seq` of the first byte.
    pub seq: Count,
    /// The bytes, base64.
    pub data: Base64,
}

/// `_ai.localix/terminals/exited`: a terminal's program ended, to each connection attached.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalExited {
    /// The terminal.
    #[serde(rename = "terminalId")]
    pub terminal_id: TerminalId,
    /// Its exit code, when it exited.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub code: Option<SafeInt>,
    /// The signal that ended it, when one did.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub signal: Option<SafeInt>,
}

crate::wire::objects!(
    TerminalsOpenParams,
    TerminalsOpenResult,
    TerminalEnd,
    TerminalEntry,
    TerminalsListResult,
    TerminalRef,
    TerminalsAttachParams,
    TerminalsAttachResult,
    TerminalsInputParams,
    TerminalsResizeParams,
    TerminalOutput,
    TerminalExited,
);
