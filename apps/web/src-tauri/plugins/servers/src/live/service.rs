//! What the foreground service says of this phone's servers: its words while anything of any of
//! them still runs, none once nothing does. A pure function of the fleet; the manager carries it
//! out, and tells it again whenever [`Fleet::change`] says that it may have moved.

use serde::Serialize;

use super::{Fleet, Live, Phase};

/// What the service's notice says and offers.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Words {
    /// What the servers do.
    pub text: String,
    /// The line under it; empty when there is none.
    pub detail: &'static str,
    /// Whether it offers Stop.
    pub stop: bool,
}

/// Why a server keeps the service on.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Keeps {
    /// Its steps are being taken.
    SetUp,
    /// Its serve runs, or starts.
    Runs,
    /// It ends, to go on with what follows.
    Restarts,
    /// It was asked to end, and something of it runs still.
    Ends,
}

impl Live {
    /// Why this server keeps the service on; none when nothing of it runs.
    pub(super) fn keeps(&self) -> Option<Keeps> {
        match self.phase {
            Phase::Installing => Some(Keeps::SetUp),
            Phase::Starting | Phase::Running => Some(Keeps::Runs),
            Phase::Stopping if self.then.is_some() => Some(Keeps::Restarts),
            Phase::Stopped if self.following => Some(Keeps::Restarts),
            _ if !self.still() => Some(Keeps::Ends),
            Phase::Stopping | Phase::Stopped | Phase::Failed => None,
        }
    }
}

impl Fleet {
    /// The service's words, none when nothing keeps it on.
    pub fn service(&self) -> Option<Words> {
        let live = self.lock();
        let count = |why: Keeps| live.values().filter(|l| l.keeps() == Some(why)).count();
        let working = "Your agents keep working while the app is closed.";
        // A Stop would change nothing for servers that only end, and no agent of theirs works on.
        let (text, detail, stop) = if count(Keeps::SetUp) > 0 {
            ("Setting up a Localix server".to_owned(), working, true)
        } else {
            match count(Keeps::Runs) {
                0 if count(Keeps::Restarts) > 0 => {
                    ("Restarting a Localix server".to_owned(), working, true)
                }
                0 if count(Keeps::Ends) > 0 => ("Stopping a Localix server".to_owned(), "", false),
                0 => return None,
                1 => ("Localix server running".to_owned(), working, true),
                runs => (format!("{runs} Localix servers running"), working, true),
            }
        };
        Some(Words { text, detail, stop })
    }
}

#[cfg(test)]
#[path = "service_tests.rs"]
mod tests;
