//! Terminals the daemon keeps open (`_ai.localix/terminals/*`): a program in a pseudo-terminal of
//! its own on this machine, which clients open, attach to from any device, type into, scroll,
//! resize and close. The daemon does not know what runs in one; what to run is the
//! [`TerminalSource`]: a harness's own interactive command, a harness's terminal sign-in, or the
//! person's shell; a closed kind (P3) in what a client sends, open in what it reads (`OpenKind`,
//! D3). The daemon keeps each terminal's screen and history, so every client sees the same one:
//! it sends frames of cells (`terminal_frame`), and takes key events, text, pastes, the mouse, the
//! wheel and focus (`terminal_input`), which it encodes as the program asked.

use serde::{Deserialize, Serialize};

use crate::ext::terminal_events::{TerminalForeground, TerminalStatus};
use crate::ids::{HarnessId, TerminalId};
use crate::wire::{Meta, OpenKind, SafeInt, Signed, Tagged, Whole, present};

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
    /// The program of one of the harness's terminal sign-in methods (`authMethods`): how a client
    /// runs a `terminal` method. A zero exit status is a sign-in made.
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
    /// The folder it runs in: absolute, a folder that exists (S2). Absent only for a sign-in
    /// method's program, which runs in the home of the environment its harness starts with.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cwd: Option<String>,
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
    /// How its program ended; absent while it runs. An ended terminal stays until it is closed,
    /// so its last screen can still be seen.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub exited: Option<TerminalEnd>,
    /// The title its program set (OSC 0, 2); absent while it set none.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub title: Option<String>,
    /// The folder its shell says it is in now (OSC 7); absent while it said none.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub folder: Option<String>,
    /// What its program says it is doing (OSC 7501), every record; absent when none.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub status: Option<Vec<TerminalStatus>>,
    /// The process in front of it; absent until the daemon has read one, and once it ended.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub foreground: Option<TerminalForeground>,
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

/// Params that name one terminal (`attach`, `detach`, `close`).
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

/// How far one `_ai.localix/terminals/scroll` moves: rows, negative toward older history.
pub type ScrollRows = Signed<-1_000_000, 1_000_000>;

/// `_ai.localix/terminals/scroll`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalsScrollParams {
    /// The terminal.
    #[serde(rename = "terminalId")]
    pub terminal_id: TerminalId,
    /// The rows to move the view by; negative is toward older history.
    pub by: ScrollRows,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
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
    TerminalsResizeParams,
    TerminalsScrollParams,
    TerminalExited,
);
