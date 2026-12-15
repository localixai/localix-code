//! What a page tells the window that shows it (TERM-136): the listener the native view hears
//! (`plugins/macos`, `pages::Listener`), which decides each navigation by the policy (`policy.rs`)
//! and tells the window's page one event, `page`, of four kinds: the page's state as the ui reads
//! it (`state.rs`), an address the page asked a window for (the ui opens it as a page tab), where
//! a find stands, and what was picked to comment on. A failure is kept until the next load starts,
//! so every state told meanwhile says it.

use std::cell::RefCell;
use std::rc::Rc;

use localix_macos::pages::{Facts as NativeFacts, Heard, Listener};
use serde::Serialize;
use tauri::{AppHandle, Emitter};

use super::policy::{Navigation, navigation};
use super::scripts::{Found, Picked, Posted, posted_of};
use super::state::{Facts, PageState, Unloaded, state_of};

/// The event the window's page hears its pages by.
pub(super) const EVENT: &str = "page";

/// One thing a page tells its window.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum Told {
    /// Its state now.
    State { id: String, state: PageState },
    /// It asked for a window at `url`: the ui opens a page tab there.
    New { id: String, url: String },
    /// Where the find `ask` stands.
    Found { id: String, ask: u64, found: Found },
    /// What the pick `ask` came to.
    Picked {
        id: String,
        ask: u64,
        picked: Option<Picked>,
    },
}

/// A page's teller: its window, its id, and what it last knew.
pub(crate) struct Teller {
    app: AppHandle,
    label: String,
    id: String,
    facts: RefCell<Facts>,
    unloaded: RefCell<Option<Unloaded>>,
}

impl Teller {
    pub(crate) fn new(app: AppHandle, label: &str, id: &str) -> Rc<Self> {
        Rc::new(Self {
            app,
            label: label.to_owned(),
            id: id.to_owned(),
            facts: RefCell::new(Facts::default()),
            unloaded: RefCell::new(None),
        })
    }

    /// Tells the window `told`; a window gone meanwhile hears nothing.
    pub(crate) fn tell(&self, told: &Told) {
        let _gone = self.app.emit_to(self.label.as_str(), EVENT, told);
    }

    /// Tells the page's state now.
    pub(crate) fn tell_state(&self) {
        let state = state_of(&self.facts.borrow(), self.unloaded.borrow().as_ref());
        let id = self.id.clone();
        self.tell(&Told::State { id, state });
    }

    /// The page did not load `url`, and why: said until the next load starts.
    pub(crate) fn unloaded(&self, url: &str, why: Unloaded) {
        self.facts.borrow_mut().url = url.to_owned();
        self.facts.borrow_mut().loading = false;
        *self.unloaded.borrow_mut() = Some(why);
        self.tell_state();
    }

    /// Where a find stands.
    pub(crate) fn found(&self, ask: u64, found: Found) {
        let id = self.id.clone();
        self.tell(&Told::Found { id, ask, found });
    }

    /// What a pick came to.
    pub(crate) fn picked(&self, ask: u64, picked: Option<Picked>) {
        let id = self.id.clone();
        self.tell(&Told::Picked { id, ask, picked });
    }
}

/// The listener the native view holds: the teller it shares with the page's commands.
pub(crate) struct Heeded(pub(crate) Rc<Teller>);

impl Listener for Heeded {
    fn may_load(&self, url: &str, new_window: bool) -> bool {
        match navigation(url, new_window) {
            Navigation::Here => true,
            Navigation::NewTab(url) => {
                let id = self.0.id.clone();
                self.0.tell(&Told::New { id, url });
                false
            }
            Navigation::Refused => false,
        }
    }

    fn heard(&self, heard: Heard) {
        let teller = &self.0;
        match heard {
            Heard::Started => *teller.unloaded.borrow_mut() = None,
            Heard::Changed(facts) => {
                *teller.facts.borrow_mut() = facts_of(facts);
                teller.tell_state();
            }
            Heard::Failed(failure) => {
                let why = Unloaded::Error {
                    domain: failure.domain,
                    code: failure.code,
                    said: failure.said,
                };
                *teller.unloaded.borrow_mut() = Some(why);
                teller.tell_state();
            }
            Heard::Download => {
                *teller.unloaded.borrow_mut() = Some(Unloaded::Download);
                teller.tell_state();
            }
            Heard::Posted(body) => {
                if let Some(Posted::Picked { ask, picked }) = posted_of(&body) {
                    teller.picked(ask, picked);
                }
            }
        }
    }
}

/// The native facts as the state reads them.
fn facts_of(facts: NativeFacts) -> Facts {
    Facts {
        url: facts.url,
        title: facts.title,
        loading: facts.loading,
        back: facts.back,
        forward: facts.forward,
    }
}

#[cfg(test)]
#[path = "teller_tests.rs"]
mod tests;
