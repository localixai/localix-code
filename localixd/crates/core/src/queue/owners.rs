//! Whose prompts a line holds: each keeps what its device may do now, and one whose device is let in
//! no more leaves the queue.

use localixd_contracts::access::DeviceGrant;
use localixd_contracts::ext::queue::PromptKey;

use super::item::Item;
use super::line::{Going, Line};
use super::step::Step;

impl Line {
    /// `access.toml` holds `grants` now: each prompt keeps its device's. Those of a device let in
    /// no more leave the queue, but for one with the sessions, which decide it.
    pub(super) fn regrant(&mut self, grants: &[DeviceGrant]) -> Vec<PromptKey> {
        let now = |item: &Item| grants.iter().find(|g| g.device == item.device).cloned();
        for item in self.items.values_mut() {
            item.grant = now(item);
        }
        if let Some(going) = &mut self.going {
            let grant = now(going.item());
            going.item_mut().grant = grant;
        }
        for step in &mut self.steps {
            step.regrant(&now);
        }
        if let Some(writing) = &mut self.writing {
            writing.then.regrant(&now);
        }
        self.unowned()
    }

    /// Takes out the prompts whose device is let in no more, and tells the store.
    pub(super) fn unowned(&mut self) -> Vec<PromptKey> {
        let armed = (self.going.iter()).filter_map(|going| match going {
            Going::Armed(item) => Some(item),
            Going::Handed(_) => None,
        });
        let gone: Vec<PromptKey> = (armed.chain(self.items.values()))
            .filter(|item| item.grant.is_none())
            .map(|item| item.key.clone())
            .collect();
        for key in &gone {
            self.take(key);
        }
        if !gone.is_empty() {
            let left = gone.iter().map(|key| (key.clone(), false)).collect();
            self.steps.push_back(Step::Gone(left));
            self.settled();
        }
        gone
    }
}
