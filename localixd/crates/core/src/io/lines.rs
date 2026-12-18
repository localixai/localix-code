//! New lines of a harness's session file, read from where the last read stopped
//! ([`ReadCall::Lines`](super::ReadCall::Lines)): how the index sees a turn run outside the daemon
//! begin and end by the marks its harness's definition gives (`index/observed.rs`). Bounded: at
//! most [`LINES_MOST_BYTES`] a read, whole lines only, a line longer than that passed over.

/// The most bytes of lines one read returns; a file with more after it is read again from there.
pub const LINES_MOST_BYTES: u64 = 256 * 1024;

/// Where a read of a file stopped: which file it was and the byte after its last line.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LinesPlace {
    /// The device it is on.
    pub dev: u64,
    /// Its inode on that device.
    pub ino: u64,
    /// The byte after the last line read.
    pub next: u64,
}

/// A read of a file's new lines.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LinesAsk {
    /// The file.
    pub path: String,
    /// Where the last read of it stopped; none for the first.
    pub from: Option<LinesPlace>,
}

/// What a read found.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Lines {
    /// Where this read stopped.
    pub place: LinesPlace,
    /// The complete lines read, oldest first.
    pub lines: Vec<String>,
    /// More lines follow: read again from `place`.
    pub more: bool,
    /// Read afresh from the file's last [`LINES_MOST_BYTES`] (a first read, a file replaced or
    /// cut shorter): what came before is not known, so nothing here says a turn ended.
    pub fresh: bool,
}

/// A bounded read of the last real activity timestamp in each listed session's file under `root`
/// (`ReadCall::SessionTimes`), using the JSON field `field` declared on the harness's `turns`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SessionTimesAsk {
    /// The harness's `sessions_dir`.
    pub root: String,
    /// JSON object path holding an ISO 8601 activity timestamp.
    pub field: Vec<String>,
    /// The harness's session ids to look up.
    pub sessions: Vec<String>,
}
