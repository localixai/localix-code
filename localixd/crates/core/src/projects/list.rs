//! The list of projects as the store keeps it, and every change a call makes of it, each a new
//! list so the one before can be put back when the store refuses. Pure: no world, no clock, so
//! `tests/projects.rs` holds it to a simple model (V1).
//!
//! The list is always in its order: the pinned first by their place (the first pinned lowest),
//! then the rest by when each was last opened, the last first, a path breaking a tie. It holds at
//! most [`PROJECTS_MAX`]; past it, the one opened longest ago that is not pinned goes (S6). At most
//! [`PINNED_MAX`] are pinned: a pin past it is refused.

use std::cmp::Reverse;

use localixd_contracts::ext::projects::{PINNED_MAX, PROJECTS_MAX};
use localixd_contracts::store::ProjectRecord;

/// Why a pin was refused.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PinRefused {
    /// No project on the list has that root.
    NotListed,
    /// [`PINNED_MAX`] are pinned already.
    Full,
}

/// The projects, in their order.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct List {
    kept: Vec<ProjectRecord>,
}

impl List {
    /// The list the store kept: a path kept twice once, in order, within its bound.
    #[must_use]
    pub fn new(mut kept: Vec<ProjectRecord>) -> Self {
        kept.sort_by(|a, b| a.path.cmp(&b.path).then(b.opened.cmp(&a.opened)));
        kept.dedup_by(|later, first| later.path == first.path);
        Self {
            kept: ordered(kept),
        }
    }

    /// Every project, in order.
    #[must_use]
    pub fn records(&self) -> &[ProjectRecord] {
        &self.kept
    }

    /// The project whose root is `path`.
    #[must_use]
    pub fn get(&self, path: &str) -> Option<&ProjectRecord> {
        self.kept.iter().find(|kept| kept.path == path)
    }

    /// Whether `path` is a project on the list.
    #[must_use]
    pub fn holds(&self, path: &str) -> bool {
        self.get(path).is_some()
    }

    /// Takes `next`, a list one of the calls below made.
    pub fn set(&mut self, next: Vec<ProjectRecord>) {
        self.kept = next;
    }

    /// `path` opened at `at` (Unix milliseconds), `repo` as its root is now: its record made, or
    /// its moment and `repo` brought up to date, its pin kept. Each open is later than every one
    /// before, so the last opened is first even within one millisecond.
    #[must_use]
    pub fn opened(&self, path: &str, repo: bool, at: u64) -> Vec<ProjectRecord> {
        let newest = self.kept.iter().map(|kept| kept.opened).max();
        let at = newest.map_or(at, |newest| at.max(newest.saturating_add(1)));
        let mut next = self.kept.clone();
        match next.iter_mut().find(|kept| kept.path == path) {
            Some(kept) => {
                kept.opened = at;
                kept.repo = repo;
            }
            None => next.push(ProjectRecord {
                path: path.to_owned(),
                pinned: None,
                opened: at,
                repo,
            }),
        }
        ordered(next)
    }

    /// `path` pinned (last among the pinned) or unpinned.
    ///
    /// # Errors
    /// [`PinRefused::NotListed`] for a root not on the list; [`PinRefused::Full`] for a new pin
    /// past [`PINNED_MAX`].
    pub fn pinned(&self, path: &str, on: bool) -> Result<Vec<ProjectRecord>, PinRefused> {
        let Some(at) = self.kept.iter().position(|kept| kept.path == path) else {
            return Err(PinRefused::NotListed);
        };
        let mut next = self.kept.clone();
        let place = match (on, next.get(at).and_then(|kept| kept.pinned)) {
            (true, Some(_)) | (false, None) => return Ok(next),
            (false, Some(_)) => None,
            (true, None) => {
                let places = next.iter().filter_map(|kept| kept.pinned);
                if places.clone().count() >= PINNED_MAX {
                    return Err(PinRefused::Full);
                }
                Some(places.max().map_or(1, |last| last.saturating_add(1)))
            }
        };
        if let Some(kept) = next.get_mut(at) {
            kept.pinned = place;
        }
        Ok(ordered(next))
    }

    /// `path` taken off the list; the same list when it is not on it.
    #[must_use]
    pub fn forgotten(&self, path: &str) -> Vec<ProjectRecord> {
        let mut next = self.kept.clone();
        next.retain(|kept| kept.path != path);
        next
    }
}

/// `projects` in the list's order and within its bound: past [`PROJECTS_MAX`], the last that is
/// not pinned goes (the one opened longest ago), else the last of all.
fn ordered(mut projects: Vec<ProjectRecord>) -> Vec<ProjectRecord> {
    projects.sort_by_key(|kept| {
        (
            kept.pinned.is_none(),
            kept.pinned,
            Reverse(kept.opened),
            kept.path.clone(),
        )
    });
    while projects.len() > PROJECTS_MAX {
        let last = projects
            .iter()
            .rposition(|kept| kept.pinned.is_none())
            .unwrap_or(projects.len().saturating_sub(1));
        projects.remove(last);
    }
    projects
}
