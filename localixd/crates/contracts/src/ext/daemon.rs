//! The daemon itself, as a client's control screen manages it (`_ai.localix/daemon/*`): what it
//! is and where it keeps its things (`info`), its own log read back and followed (`logs`,
//! `logs/follow`, told as `_ai.localix/daemon/log`), and a restart in place (`restart`).
//!
//! `_ai.localix/machine/info` stays what any device may read of the machine and of the daemon's
//! version and uptime ([`DaemonInfo`]); `daemon/info` gives the same [`DaemonInfo`] with what only
//! the person who manages the machine sees: its folders, its addresses, its program and its link.
//! The log holds what every device did, so these methods are the owner's (S1, S7).

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::ext::machine::DaemonInfo;
use crate::time::Timestamp;
use crate::wire::{Count, Meta, Open, OpenKind, Tagged, Variant, Whole, present};

/// How many lines `_ai.localix/daemon/logs` gives when its params name none.
pub const LOG_LINES_DEFAULT: u64 = 200;

/// The most lines one `_ai.localix/daemon/logs` gives.
pub const LOG_LINES_MAX: u64 = 2000;

/// How long a restart waits for the turns in flight before it stops their harnesses anyway, in
/// seconds: a turn the person left running does not keep the daemon from restarting.
pub const RESTART_GRACE_SECONDS: u64 = 30;

/// How many lines one `_ai.localix/daemon/logs` asks for.
pub type LogLines = Whole<1, LOG_LINES_MAX>;

/// The most bytes of one log line read into an entry (S6): a longer one is a [`LogEntry::Text`]
/// cut here, so the most lines asked stay a few megabytes.
pub const LOG_ENTRY_BYTES: usize = 4096;

/// How much a log line matters, least last.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LogLevel {
    /// Something went wrong or may need the person.
    Warn,
    /// What the daemon did.
    Info,
    /// The detail of what it did.
    Debug,
}

impl Variant for LogLevel {}

impl LogLevel {
    /// Whether a line of this level is one of those `least` asks for: `least` and every level
    /// that matters more.
    #[must_use]
    pub fn within(self, least: Self) -> bool {
        self <= least
    }
}

/// How the link to the relay stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LinkState {
    /// No link: the machine is signed out, or the relay is off.
    Off,
    /// Up.
    Up,
    /// Down, dialling again; a link a newer one replaced reads so too.
    Down,
}

impl Variant for LinkState {}

/// Where the daemon's program was put.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ProgramPlace {
    /// Under the daemon's own folder, where `install.sh` puts it and the daemon updates it.
    Own,
    /// Anywhere else (a package manager's folder, an app's bundle, a build): updated by
    /// whatever put it there.
    Elsewhere,
}

impl Variant for ProgramPlace {}

/// The daemon's store file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[serde(rename_all = "camelCase")]
pub struct DaemonStore {
    /// Its path.
    pub path: String,
    /// Its format, `pragma user_version`: the store migrates an older file when it opens it and
    /// refuses a newer one, so it is the format this daemon writes.
    pub format: Count,
    /// Its size on disk, in bytes.
    pub bytes: Count,
}

/// The link to the relay, as the daemon last said it (`link.status.json`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[serde(rename_all = "camelCase")]
pub struct DaemonLink {
    /// How it stands; a state a client does not know is shown as it came.
    pub state: Open<LinkState>,
    /// The relay's address; absent with no link begun. Never a credential.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub url: Option<String>,
    /// When it came to `state`.
    pub since: Timestamp,
}

/// The program the daemon runs from.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[serde(rename_all = "camelCase")]
pub struct DaemonProgram {
    /// Its file, as it was started: what a restart runs again.
    pub path: String,
    /// Where it was put; a place a client does not know is shown as it came.
    pub place: Open<ProgramPlace>,
}

/// `_ai.localix/daemon/info`'s result: the daemon's facts for the person who manages it. No
/// credential, token or key is among them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[serde(rename_all = "camelCase")]
pub struct DaemonInfoResult {
    /// Its version, start and uptime, as `_ai.localix/machine/info` says them.
    pub daemon: DaemonInfo,
    /// The newest protocol number it speaks (`ai.localix/protocol`).
    pub protocol: Count,
    /// Its process id. A restart replaces the program in the same process, so it stays.
    pub pid: Count,
    /// Its own folder, where it keeps its store, keys and logs.
    pub folder: String,
    /// The file its log is written to; absent when it writes to its error output.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub log_file: Option<String>,
    /// The socket (on Windows, the named pipe) `localixd serve` listens on; absent for a daemon
    /// that serves one client on its stdio.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub socket: Option<String>,
    /// The TCP address it listens on (`127.0.0.1:7777`), when one is set.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub tcp: Option<String>,
    /// Its store.
    pub store: DaemonStore,
    /// Its link; absent for a daemon that keeps none (only `serve` does).
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub link: Option<DaemonLink>,
    /// Its program.
    pub program: DaemonProgram,
    /// Whether `_ai.localix/daemon/restart` can restart it: only `serve`, on a system that can
    /// replace a process's program.
    pub restartable: bool,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/daemon/logs`' params.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[serde(rename_all = "camelCase")]
pub struct DaemonLogsParams {
    /// How many of the last lines, at most [`LOG_LINES_MAX`]; [`LOG_LINES_DEFAULT`] when absent.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub lines: Option<LogLines>,
    /// The least a line must matter: that level and those above it. Absent, every line. A line
    /// that is not one of the daemon's (a crash's message) is always given.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub level: Option<LogLevel>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// One line of the daemon's log.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum LogEntry {
    /// A line the daemon wrote.
    Line {
        /// When; absent for a line written without its moment.
        #[serde(
            default,
            deserialize_with = "present",
            skip_serializing_if = "Option::is_none"
        )]
        at: Option<Timestamp>,
        /// How much it matters; a level a client does not know is shown as it came.
        level: Open<LogLevel>,
        /// What happened (`socket.listening`).
        event: String,
        /// What it happened to, each field as written: a value named like a secret is
        /// `[redacted]`, and a credential inside any text is cut out (S7).
        fields: BTreeMap<String, String>,
    },
    /// Text in the log's file that is not a line of the daemon's (a crash's message), as it is.
    Text {
        /// The text as it is in the file; a line longer than [`LOG_ENTRY_BYTES`] is given as
        /// text too, cut there.
        text: String,
    },
}

impl Tagged for LogEntry {
    const TAG: &'static str = "kind";
    const KINDS: &'static [&'static str] = &["line", "text"];
}

/// `_ai.localix/daemon/logs`' result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[serde(rename_all = "camelCase")]
pub struct DaemonLogsResult {
    /// The last lines asked for, oldest first; a kind a client does not know is skipped.
    pub entries: Vec<OpenKind<LogEntry>>,
    /// The file read; absent when the daemon writes its log to its error output, and then there
    /// are no entries.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub file: Option<String>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/daemon/logs/follow`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[serde(rename_all = "camelCase")]
pub struct DaemonLogsFollowParams {
    /// Whether this connection is sent each line as it is written, until it says `false` or
    /// closes.
    pub on: bool,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/daemon/log`: lines the daemon wrote, to a connection that follows its log.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[serde(rename_all = "camelCase")]
pub struct DaemonLog {
    /// The lines, oldest first; a kind a client does not know is skipped.
    pub entries: Vec<OpenKind<LogEntry>>,
    /// Lines written since the last notification that are not among these, as the daemon wrote
    /// faster than they could be sent; absent when none was.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub missed: Option<Count>,
}

crate::wire::objects!(
    DaemonStore,
    DaemonLink,
    DaemonProgram,
    DaemonInfoResult,
    DaemonLogsParams,
    DaemonLogsResult,
    DaemonLogsFollowParams,
    DaemonLog,
);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_level_is_within_itself_and_those_below_it() {
        assert!(LogLevel::Warn.within(LogLevel::Warn));
        assert!(LogLevel::Warn.within(LogLevel::Debug));
        assert!(LogLevel::Info.within(LogLevel::Info));
        assert!(!LogLevel::Info.within(LogLevel::Warn));
        assert!(!LogLevel::Debug.within(LogLevel::Info));
    }
}
