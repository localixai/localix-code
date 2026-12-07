//! The machine's process table, as the system says it (`os::Processes`): each process's id, its
//! tree's, and when it started. A start time is what tells a process from a later one that was
//! given the same id; it is compared whole and never read for anything else.

use crate::os::{Native, Processes as _};

/// One process of the table.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Row {
    /// Its id.
    pub pid: u32,
    /// The id of the tree it is in (its group's on Unix).
    pub group: u32,
    /// When it started, in the system's own words, the same each time it is read.
    pub started: String,
}

/// Every process of the machine; none when the table cannot be read.
pub async fn everything() -> Option<Vec<Row>> {
    Native::everything().await
}

/// The processes `pids` name, those still there; none when the table cannot be read.
pub async fn these(pids: &[u32]) -> Option<Vec<Row>> {
    Native::these(pids).await
}
