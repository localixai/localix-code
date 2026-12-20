//! Terminals the daemon keeps open (`_ai.localix/terminals/*`): a program in a pseudo-terminal of
//! its own on this machine, which clients open, attach to from any device, type into, scroll,
//! resize and close. The daemon does not know what runs in one; what to run is the
//! [`TerminalSource`]: a harness's own interactive command, a harness's terminal sign-in, or the
//! person's shell; a closed kind (P3) in what a client sends, open in what it reads (`OpenKind`,
//! D3). The daemon keeps each terminal's screen and history, so every client sees the same one:
//! it sends frames of cells (`terminal_frame`), and takes key events, text, pastes, the mouse, the
//! wheel and focus (`terminal_input`), which it encodes as the program asked.

use serde::{Deserialize, Serialize};

use crate::ext::sign_in::AuthFlow;
use crate::ext::terminal_events::{TerminalForeground, TerminalStatus};
use crate::ids::{HarnessId, TerminalId};
use crate::wire::{Count, Meta, Open, OpenKind, SafeInt, Signed, Tagged, True, Whole, present};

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
    /// The person's own shell, in the folder (`terminals.shell`, S1): their login shell, or a
    /// command line run as the system's plain shell runs one (`sh -c`), the terminal ending
    /// with it.
    Shell {
        /// The command line; absent, the login shell.
        #[serde(
            default,
            deserialize_with = "present",
            skip_serializing_if = "Option::is_none"
        )]
        command: Option<String>,
    },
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
            Self::Shell { .. } => None,
        }
    }
}

/// One variable of a terminal's environment (`_ai.localix/terminals/open`'s `env`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalEnvVar {
    /// Its name: not empty, without `=` or NUL.
    pub name: String,
    /// Its value: without NUL.
    pub value: String,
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
    /// The text of an earlier screen (a terminal open again in the place of one that was lost),
    /// shown faint before the program's first output; at most [`RESTORE_MOST`] bytes.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub restore: Option<String>,
    /// A shell's whole environment in place of the daemon's base set (the calling agent's, for
    /// a terminal an agent opens); the terminal's own variables go over it. At most
    /// [`ENV_VARS`] variables of [`ENV_MOST`] bytes in all; only for the `shell` source.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub env: Option<Vec<TerminalEnvVar>>,
    /// The way a sign-in method's program signs in, one of its `flows`; absent, the daemon
    /// chooses by where the client is. Only for the `signIn` source.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub flow: Option<AuthFlow>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// The most bytes of an earlier screen's text `open` takes.
pub const RESTORE_MOST: usize = 1 << 20;
/// The most bytes of a shell's command line.
pub const COMMAND_MOST: usize = 64 * 1024;
/// The most variables `open`'s `env` holds.
pub const ENV_VARS: usize = 1024;
/// The most bytes of `open`'s `env`, every name and value together.
pub const ENV_MOST: usize = 1 << 20;

/// `_ai.localix/terminals/open`'s result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalsOpenResult {
    /// The terminal.
    #[serde(rename = "terminalId")]
    pub terminal_id: TerminalId,
    /// The way a sign-in's program signs in, where its method declares one.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub flow: Option<Open<AuthFlow>>,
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
    /// `true` while the program in front reads a line it does not show (a password); absent
    /// otherwise.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub secret: Option<True>,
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
    /// A cell's width in pixels, told the program with its height (`cellHeight`): the
    /// terminal's size in pixels is the cells times the cell; absent, unknown (0).
    #[serde(rename = "cellWidth", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cell_width: Option<Cells>,
    /// A cell's height in pixels, with `cellWidth`.
    #[serde(rename = "cellHeight", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cell_height: Option<Cells>,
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

/// `_ai.localix/terminals/exited`: a terminal's program ended, to each connection attached; one a
/// client closed, or one ended before that the daemon let go of for a new terminal, is told
/// `closed`, with no code or signal.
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
    /// `true` when it is gone: it ended because a client closed it (`terminals/close`), the end
    /// asked for, or it had ended before and the daemon let go of it to make room for a new
    /// terminal; neither a code nor a signal is told. Absent otherwise.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub closed: Option<True>,
}

/// `_ai.localix/terminals/ofProcess`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalsOfProcessParams {
    /// A process of this machine.
    pub pid: Count,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/terminals/ofProcess`'s result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalsOfProcessResult {
    /// The terminal whose program is the process or one of its ancestors; absent when none the
    /// device may reach is.
    #[serde(rename = "terminalId", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub terminal_id: Option<TerminalId>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/terminals/secret`: whether the program in front of a terminal reads a line it
/// does not show (its terminal's echo off, its lines gathered: a password), told when it
/// changes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalSecret {
    /// The terminal.
    #[serde(rename = "terminalId")]
    pub terminal_id: TerminalId,
    /// Whether it reads one now.
    pub reading: bool,
}

/// The daemon's own code: a terminal was not opened, as many run as may run at once (`data`:
/// [`TerminalsFull`]). A terminal whose program ended holds no place.
pub const TERMINALS_FULL: i32 = -32015;

/// The `data` of a [`TERMINALS_FULL`] error.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalsFull {
    /// How many terminals may run at once (`daemon.toml`'s `[terminals] open`).
    pub most: Count,
    /// Why, in words a person reads, with what to do: close one.
    pub reason: String,
}

crate::wire::objects!(
    TerminalsFull,
    TerminalEnvVar,
    TerminalsOfProcessParams,
    TerminalsOfProcessResult,
    TerminalSecret,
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
