//! The folders the harnesses are installed in, followed while a client listens: the folder of each
//! command found by its absolute path (an upgrade or an uninstall writes there), and every folder
//! of the daemon's `PATH` (an agent installed there), but the daemon's own. The first client to
//! listen checks the machine, for what came while nobody followed. Settled after each step from the
//! pool and the peers, so a check that moved a command, or the first or last client, changes what is
//! followed then; a step that changed neither them nor the `PATH` (a streamed word) makes nothing
//! out. A change heard there checks the machine again (`check`), coalesced with a check running. By
//! events alone: no quiet period is waited for, as a check running takes the rest of a burst into
//! the one after it.

use std::collections::BTreeSet;

use super::Host;
use crate::World;
use crate::io::WatchCall;

/// What the folders followed were made out of, beside the `PATH`: with the same again they are the
/// same.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct MadeOf {
    /// The pool's entries, by their revision.
    harnesses: u64,
    /// Whether a client listens.
    listening: bool,
}

impl MadeOf {
    fn now(world: &World) -> Self {
        Self {
            harnesses: world.pool().revision(),
            listening: world.peers().iter().any(|(_, peer)| peer.initialized()),
        }
    }
}

impl Host {
    /// After each step: the check due started when none runs, and the install folders followed
    /// as the pool and the peers say now.
    pub fn settle(&mut self, world: &mut World) {
        let now = MadeOf::now(world);
        if self.made_of == Some(now) {
            self.start_due(world);
            return;
        }
        self.made_of = Some(now);
        let wanted = self.wanted(world, now.listening);
        // The first client to listen: what was installed while nobody did is found now.
        if self.places.is_empty() && !wanted.is_empty() {
            self.machine_check();
        }
        self.start_due(world);
        for place in self.places.difference(&wanted) {
            world.watch(WatchCall::UnfollowInstall {
                place: place.clone(),
            });
        }
        for place in wanted.difference(&self.places) {
            world.watch(WatchCall::FollowInstall {
                place: place.clone(),
            });
        }
        self.places = wanted;
    }

    /// The install folders to follow: none while no client is `listening`.
    fn wanted(&self, world: &World, listening: bool) -> BTreeSet<String> {
        if !listening {
            return BTreeSet::new();
        }
        let installed = (world.pool().entries().iter())
            .filter_map(|entry| self.paths.parent(entry.checked.command.as_deref()?));
        installed
            .chain(self.path.iter().cloned())
            .filter(|place| {
                !self
                    .own
                    .as_deref()
                    .is_some_and(|own| self.paths.within(place, own))
            })
            .collect()
    }

    /// The machine reported a change in an install folder or a `PATH` folder.
    pub(crate) fn installed(&mut self, place: &str) {
        if self.places.contains(place) {
            self.heard();
        }
    }
}

#[cfg(test)]
mod tests {
    use localixd_contracts::access::PathFlavor::{Posix, Windows};

    #[test]
    fn a_command_by_its_absolute_path_is_followed_in_its_folder() {
        assert_eq!(Posix.parent("/opt/bin/agent").as_deref(), Some("/opt/bin"));
        assert_eq!(Posix.parent("/agent").as_deref(), Some("/"));
        assert_eq!(Posix.parent("agent"), None);
        assert_eq!(Posix.parent("bin/agent"), None);
        assert_eq!(
            Windows.parent(r"C:\bin\agent.exe").as_deref(),
            Some(r"C:\bin")
        );
        assert!(Posix.within("/home/a/.localixd/agents/x", "/home/a/.localixd"));
        assert!(!Posix.within("/home/a/.localixd-other", "/home/a/.localixd"));
    }
}
