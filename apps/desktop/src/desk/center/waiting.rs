//! What in a project waits for the person, as the center shows it now: the events that want
//! them, by title, for an agent's view of the window (`desk/snapshot.rs`). Nothing is gathered
//! here: it is what the window was last painted with.

use crate::desk::Desk;

impl Desk {
    /// The titles of what waits for the person in project `group`, in the center's order.
    pub(in crate::desk) fn waiting_in(&self, group: &str) -> Vec<String> {
        (crate::lock(&self.center).shown.iter())
            .filter(|event| event.group == group && event.look.urgent)
            .map(|event| event.title.clone())
            .collect()
    }
}
