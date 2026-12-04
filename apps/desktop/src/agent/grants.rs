//! Who may call the window's tools: a grant a chat session holds, found by its token. A token is
//! made by the caller from the system's random source, kept in memory only (never on disk, never
//! in a log), compared in constant time, and gone when its chat closes: the agent of a chat that
//! is gone is refused like a stranger.

use std::path::PathBuf;
use std::sync::Mutex;

/// What a token stands for: the chat (its tab's key) and the project it works in.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Grant {
    pub chat: String,
    pub project: PathBuf,
}

/// The grants given, by token.
#[derive(Default)]
pub struct Grants(Mutex<Vec<(String, Grant)>>);

impl Grants {
    /// `grant` given under `token`; a chat holds one grant, so one it held before is taken back.
    pub fn give(&self, token: String, grant: Grant) {
        let mut given = self.lock();
        given.retain(|(_, held)| held.chat != grant.chat);
        given.push((token, grant));
    }

    /// The grant `token` stands for, if any: every token is compared whole, so the time taken
    /// says nothing of how much of one was right.
    pub fn find(&self, token: &str) -> Option<Grant> {
        let given = self.lock();
        let mut found = None;
        for (held, grant) in given.iter() {
            if same(held.as_bytes(), token.as_bytes()) {
                found = Some(grant.clone());
            }
        }
        found
    }

    /// The grant of `chat` taken back: its token is refused from now on.
    pub fn revoke(&self, chat: &str) {
        self.lock().retain(|(_, held)| held.chat != chat);
    }

    /// Every grant taken back.
    pub fn revoke_all(&self) {
        self.lock().clear();
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Vec<(String, Grant)>> {
        self.0
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }
}

/// Whether `a` and `b` are equal, in a time that depends on their lengths alone.
fn same(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    a.iter().zip(b).fold(0u8, |diff, (x, y)| diff | (x ^ y)) == 0
}

#[cfg(test)]
#[path = "grants_tests.rs"]
mod tests;
