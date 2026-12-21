//! A session's file looked for by its harness's id under the folder its harness keeps sessions in
//! ([`ReadCall::Find`](super::ReadCall::Find)): asked once for a live session, when the sessions
//! first need its print (`sessions/outside.rs`); the folder is never followed.

use super::Print;

/// Where to look and what for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FindAsk {
    /// The harness's sessions folder (`sessionsAt`).
    pub root: String,
    /// What the file's name holds: the harness's id of the session.
    pub name: String,
}

/// The file found and its print, taken as it was found.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Found {
    /// Its path.
    pub path: String,
    /// Its print.
    pub print: Print,
}
