//! A live session's folder and harness, for a family that decides a grant against them (the
//! computer's `begin`, LXD-043) and for the MCP bridge that serves its tools.

use localixd_contracts::ids::SessionId;

use super::Sessions;
use crate::World;
use crate::io::McpCall;
use crate::machine::Place;

impl Sessions {
    /// A message a harness posted to the MCP bridge.
    pub(crate) fn mcp(&mut self, world: &mut World, call: McpCall) {
        let placed = super::narrowed::placed(&self.live);
        self.bridge.posted(world, call, &placed);
    }

    /// Where a live session runs; none for one this run does not hold.
    pub(crate) fn place(&self, id: &SessionId) -> Option<Place> {
        let live = self.live.get(id)?;
        Some(Place {
            cwd: live.cwd.clone(),
            harness: live.harness.clone(),
            running: live.turning(),
        })
    }
}
