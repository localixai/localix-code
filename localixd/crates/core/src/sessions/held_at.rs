//! A live session's folder and harness, for a family that decides a grant against them (the
//! computer's `begin`, LXD-043).

use localixd_contracts::ids::SessionId;

use super::Sessions;
use crate::computer::Place;

impl Sessions {
    /// Where a live session runs; none for one this run does not hold.
    pub(crate) fn place(&self, id: &SessionId) -> Option<Place> {
        let live = self.live.get(id)?;
        Some(Place {
            cwd: live.cwd.clone(),
            harness: live.harness.clone(),
        })
    }
}
