//! What the store fails with, typed and carrying its cause (err-thiserror-lib, err-source-chain).

use std::path::PathBuf;

/// A failure of the SQLite store.
#[derive(Debug, thiserror::Error)]
pub enum Error {
    /// The file was written by a newer localixd: its format is above every one this daemon
    /// knows. It is left as it was, byte for byte (S4, M5).
    #[error(
        "{} has store version {found}, written by a newer localixd; this localixd reads store \
         versions up to {latest}. Update localixd to open it (the file is left as it was)",
        path.display()
    )]
    Newer {
        /// The file.
        path: PathBuf,
        /// The version in the file (`pragma user_version`).
        found: u32,
        /// The version this daemon writes, the newest it knows.
        latest: u32,
    },
    /// The file's version was never written by a released localixd (below the oldest one, or
    /// negative), so no step starts from it. It is left as it was (M5).
    #[error(
        "{} has store version {found}, which no released localixd wrote (the oldest is \
         {oldest}); the file is left as it was: move it away to start again",
        path.display()
    )]
    Unknown {
        /// The file.
        path: PathBuf,
        /// The version in the file (`pragma user_version`, a signed 32-bit number).
        found: i32,
        /// The oldest version this daemon migrates.
        oldest: u32,
    },
    /// The copy a migration starts from could not be made, so the file was not migrated and is
    /// left as it was (M6).
    #[error(
        "cannot copy {} to {} before migrating it from store version {from}; the file is left \
         as it was",
        path.display(),
        to.display()
    )]
    Backup {
        /// The file.
        path: PathBuf,
        /// Where the copy was to go.
        to: PathBuf,
        /// The version the file is at.
        from: u32,
        /// Why: the copy's file could not be made, or SQLite could not write it.
        #[source]
        source: Box<dyn std::error::Error + Send + Sync>,
    },
    /// A migration step failed; its transaction was taken back, so the file stays at the version
    /// before it (M4).
    #[error(
        "cannot migrate {} to store version {to}; it stays at the version before",
        path.display()
    )]
    Step {
        /// The file.
        path: PathBuf,
        /// The version the step produces.
        to: u32,
        /// SQLite's answer.
        #[source]
        source: rusqlite::Error,
    },
    /// A table rebuild left the file inconsistent (a foreign key pointing at nothing, or a
    /// damaged page); the step was taken back (M7).
    #[error(
        "the check after migrating {} to store version {to} found {found}; the step was taken back",
        path.display()
    )]
    Check {
        /// The file.
        path: PathBuf,
        /// The version the step produces.
        to: u32,
        /// What the check found.
        found: String,
    },
    /// The file or one of its WAL files could not be made readable by the person alone (S4).
    #[error("cannot make {} readable by its owner alone", path.display())]
    Private {
        /// The file.
        path: PathBuf,
        /// Why.
        #[source]
        source: std::io::Error,
    },
    /// A session was to point at a harness session another of our sessions stands for.
    #[error("that harness session is already another session's")]
    Taken,
    /// A harness's facts could not be written as JSON.
    #[error("a harness's facts could not be written as JSON")]
    Facts(#[source] serde_json::Error),
    /// A harness's facts were written as JSON other than an object, which the file cannot keep.
    #[error("a harness's facts are not a JSON object")]
    FactsShape,
    /// SQLite refused an operation.
    #[error("sqlite refused to {op}")]
    Sqlite {
        /// What was being done, for the reader of the log.
        op: &'static str,
        /// SQLite's answer.
        #[source]
        source: rusqlite::Error,
    },
}

impl Error {
    /// A `map_err` for an operation SQLite may refuse.
    pub(crate) fn sqlite(op: &'static str) -> impl Fn(rusqlite::Error) -> Self {
        move |source| Self::Sqlite { op, source }
    }
}
