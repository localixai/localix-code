//! What the shell reads of the daemon itself: its facts for `_ai.localix/daemon/info`, read anew
//! at each ask (its store grows, its link comes and goes), and the last lines of its own log for
//! `_ai.localix/daemon/logs`, read from the file by the shell and made entries by the core's own
//! reading of a line (`daemon::lines`). Its version, start and uptime are the core's.

use localixd_contracts::ext::daemon::{DaemonLink, DaemonProgram, DaemonStore, LogEntry, LogLevel};
use localixd_contracts::wire::Count;

/// The daemon's facts, as the shell reads them.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DaemonFacts {
    /// Its process id.
    pub pid: Count,
    /// Its own folder.
    pub folder: String,
    /// Its log's file; none when it writes to its error output.
    pub log_file: Option<String>,
    /// The socket `serve` listens on; none on stdio.
    pub socket: Option<String>,
    /// The TCP address it listens on, when one is set.
    pub tcp: Option<String>,
    /// Its store.
    pub store: DaemonStore,
    /// Its link, as its status file says it; none for a daemon that keeps none.
    pub link: Option<DaemonLink>,
    /// Its program.
    pub program: DaemonProgram,
}

/// The lines a `_ai.localix/daemon/logs` asks for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LogAsk {
    /// How many of the last.
    pub lines: usize,
    /// The least a line of the daemon's must matter; none, every line.
    pub least: Option<LogLevel>,
}

/// The last lines of the daemon's log, as the shell read them.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LogTail {
    /// The file read; none when the log goes to the error output.
    pub file: Option<String>,
    /// The lines, oldest first.
    pub entries: Vec<LogEntry>,
}
