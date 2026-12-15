//! What a page shows now (TERM-136), kept from what its native view says on any system: its facts
//! (address, title, loading, Back, Forward), why its last load did not come, said until the next
//! load starts, and the load it shows (`epoch.rs`), new at each navigation it commits. The state
//! the ui is told is made from it (`state.rs`). Pure.

use super::epoch;
use super::state::{Facts, PageState, Unloaded, state_of};

/// A page as its view last said it.
#[derive(Debug, Default)]
pub(crate) struct Seen {
    facts: Facts,
    unloaded: Option<Unloaded>,
    epoch: Option<String>,
}

impl Seen {
    /// A load starts: what kept the last one from coming is said no more.
    pub(crate) fn started(&mut self) {
        self.unloaded = None;
    }

    /// A navigation committed: the page shows a load of its own.
    pub(crate) fn committed(&mut self) {
        self.epoch = Some(epoch::next());
    }

    /// What the view says of the page now.
    pub(crate) fn changed(&mut self, facts: Facts) {
        self.facts = facts;
    }

    /// The last load did not come, and why: it loads no more.
    pub(crate) fn failed(&mut self, why: Unloaded) {
        self.facts.loading = false;
        self.unloaded = Some(why);
    }

    /// The load was stopped, with nothing to say of it: it loads no more.
    #[cfg(any(target_os = "android", test))]
    pub(crate) fn stopped(&mut self) {
        self.facts.loading = false;
    }

    /// `url` was not loaded at all, and why: shown as the page's address, not loading.
    pub(crate) fn unloaded(&mut self, url: &str, why: Unloaded) {
        url.clone_into(&mut self.facts.url);
        self.facts.loading = false;
        self.unloaded = Some(why);
    }

    /// The state the ui is told.
    pub(crate) fn state(&self) -> PageState {
        state_of(&self.facts, self.unloaded.as_ref(), self.epoch.as_deref())
    }

    /// The load the page shows; none before its first commits (Android reads it with the state).
    #[cfg(any(target_os = "macos", test))]
    pub(crate) fn epoch(&self) -> Option<String> {
        self.epoch.clone()
    }

    /// The address the page shows.
    #[cfg(any(target_os = "android", test))]
    pub(crate) fn url(&self) -> &str {
        &self.facts.url
    }
}

#[cfg(test)]
#[path = "seen_tests.rs"]
mod tests;
