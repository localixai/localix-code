//! What a page shows now (TERM-136), kept from what its native view says on any system: its facts
//! (address, title, loading, Back, Forward), why its last load did not come, said until the next
//! load starts, and the load it shows (`epoch.rs`), new at each navigation it commits. The address
//! is that load's: a view may tell the address of a load still on its way, and another site's is
//! shown only once that load takes the page's place. The state the ui is told is made from it
//! (`state.rs`). Pure.

use url::Url;

use super::epoch;
use super::state::{Facts, PageState, Unloaded, state_of};

/// A page as its view last said it.
#[derive(Debug, Default)]
pub(crate) struct Seen {
    facts: Facts,
    unloaded: Option<Unloaded>,
    /// The address that did not load, where it is another than the view's: the Mac's keeps the page
    /// before's.
    at: Option<String>,
    /// Whether the view still holds the page before the load that failed: Back returns to it.
    beside: bool,
    epoch: Option<String>,
    /// Whether a navigation committed since the view last said what it shows.
    fresh: bool,
    /// The title of the load it shows: WebKit's view forgets it as another load begins, which may
    /// come to nothing.
    title: String,
}

impl Seen {
    /// A load starts: what kept the last one from coming is said no more. After one that did not
    /// come the view holds the system's own error page or nothing, both white: the page has no load
    /// to show until the next commits, unless the view still holds the one before.
    pub(crate) fn started(&mut self) {
        if self.unloaded.is_some() && !self.beside {
            self.epoch = None;
        }
        self.unloaded = None;
        self.at = None;
        self.beside = false;
    }

    /// A navigation committed: the page shows a load of its own.
    pub(crate) fn committed(&mut self) {
        self.epoch = Some(epoch::next());
        self.fresh = true;
        self.title.clear();
    }

    /// What the view says of the page now.
    pub(crate) fn changed(&mut self, mut facts: Facts) {
        if self.on_its_way(&facts) {
            self.facts.url.clone_into(&mut facts.url);
        }
        self.fresh = false;
        self.facts = facts;
        if self.facts.title.is_empty() {
            self.title.clone_into(&mut self.facts.title);
        } else {
            self.facts.title.clone_into(&mut self.title);
        }
    }

    /// Whether the address `facts` name is another site's, of a load that has not taken the place
    /// of the one shown. Told by what the view shows, not by a load's start: the Mac's view says
    /// the address first.
    fn on_its_way(&self, facts: &Facts) -> bool {
        self.epoch.is_some()
            && !self.fresh
            && facts.loading
            && facts.url != self.facts.url
            && !same_site(&facts.url, &self.facts.url)
    }

    /// The last load did not come, and why: it loads no more.
    pub(crate) fn failed(&mut self, why: Unloaded) {
        self.facts.loading = false;
        self.unloaded = Some(why);
    }

    /// The load of `url` did not come, and why.
    #[cfg(any(target_os = "macos", test))]
    pub(crate) fn failed_at(&mut self, url: Option<String>, why: Unloaded) {
        self.at = url.filter(|url| !url.is_empty());
        self.beside = self.at.is_some() && self.epoch.is_some();
        self.failed(why);
    }

    /// Back, asked while a load that failed is said over the page the view still holds: that page
    /// is shown again, with no step of the view's; false when there is none.
    #[cfg(any(target_os = "macos", test))]
    pub(crate) fn returns(&mut self) -> bool {
        let beside = self.beside;
        if beside {
            self.started();
        }
        beside
    }

    /// The load was stopped, with nothing to say of it: it loads no more.
    pub(crate) fn stopped(&mut self) {
        self.facts.loading = false;
    }

    /// `url` was not loaded at all, and why: shown as the page's address, not loading.
    pub(crate) fn unloaded(&mut self, url: &str, why: Unloaded) {
        self.at = Some(url.to_owned());
        self.failed(why);
    }

    /// The view came to a file at `url`: why no page came where it shows none yet, else true, the
    /// page it shows staying as it is, no longer loading.
    pub(crate) fn file(&mut self, url: &str, name: &str) -> bool {
        self.facts.loading = false;
        if self.epoch.is_some() && self.unloaded.is_none() {
            return true;
        }
        self.unloaded(url, Unloaded::Download(name.to_owned()));
        false
    }

    /// The state the ui is told.
    pub(crate) fn state(&self) -> PageState {
        let mut state = state_of(&self.facts, self.unloaded.as_ref(), self.epoch.as_deref());
        if let Some(at) = self.at.as_ref().filter(|_| self.unloaded.is_some()) {
            at.clone_into(&mut state.url);
        }
        state.back |= self.beside;
        state
    }

    /// The load the page shows; none before its first commits (Android reads it with the state).
    #[cfg(any(target_os = "macos", test))]
    pub(crate) fn epoch(&self) -> Option<String> {
        self.epoch.clone()
    }

    /// The address the page shows.
    #[cfg(any(target_os = "android", target_os = "macos", test))]
    pub(crate) fn url(&self) -> &str {
        self.at.as_ref().unwrap_or(&self.facts.url)
    }
}

/// Whether two addresses are of one origin; an address with none of its own (`about:blank`) shares
/// it with no other.
fn same_site(one: &str, other: &str) -> bool {
    match (Url::parse(one), Url::parse(other)) {
        (Ok(one), Ok(other)) => one.origin() == other.origin(),
        _ => false,
    }
}

#[cfg(test)]
#[path = "seen_tests.rs"]
mod tests;
