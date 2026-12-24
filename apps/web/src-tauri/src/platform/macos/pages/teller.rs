//! What a page tells the window that shows it (TERM-136): the listener the native view hears
//! (`plugins/macos`, `pages::Listener`), which decides each navigation by the policy and tells the
//! window's page one event, `page`, of the kinds every system tells (`crate::pages::told`: its
//! state, kept from what WebKit says by `crate::pages::seen`, an address the page asked a window
//! for, where a find stands, what was picked to comment on) and of the Mac's own: what an agent's
//! hands call (`hands.rs`) and picture (`shot.rs`) came to. A failure is kept until the next load
//! starts, so every state told meanwhile says it. The hands' calls are kept while they wait: a
//! navigation committed meanwhile tells each lost, and the page's end tells each why, so nothing
//! waits on a page gone. It keeps what the page asks its own site for too (`crate::pages::requests`),
//! and answers a call that waits for the answers of an act.

use std::cell::RefCell;
use std::rc::Rc;
use std::time::Instant;

use localix_macos::pages::{Facts as NativeFacts, Heard, Listener, after};
use objc2::MainThreadMarker;
use serde::Serialize;
use tauri::{AppHandle, Emitter};

use super::hands::{Answers, Outcome, reply_of};
use super::shot::Shooting;
use super::waits::Waits;
use crate::pages::evidence::{Picked, Posted, posted_of};
use crate::pages::policy::{allowed, openable};
use crate::pages::requests::Requests;
use crate::pages::scripts::Found;
use crate::pages::seen::Seen;
use crate::pages::state::{Facts, Unloaded, failure_sentence};
use crate::pages::told::{EVENT, PickedOn, Told as PageTold};

/// One thing a page tells its window: a kind every system tells, or one of the hands'.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum Told {
    /// What the hands' call `ask` came to, on the load it was made on.
    Hands {
        id: String,
        ask: u64,
        epoch: Option<String>,
        #[serde(flatten)]
        outcome: Outcome,
    },
    /// What the picture `ask` came to.
    Shot {
        id: String,
        ask: u64,
        #[serde(flatten)]
        shooting: Shooting,
    },
    /// A kind every system tells, as it is.
    #[serde(untagged)]
    Page(PageTold),
}

/// A page's teller: its window, its id, and what it last knew.
pub(crate) struct Teller {
    app: AppHandle,
    label: String,
    id: String,
    /// What the page shows, as WebKit last said it.
    seen: RefCell<Seen>,
    /// The hands' calls and pictures that wait, by ask.
    waits: RefCell<Waits>,
    /// What the page asks its own site for.
    requests: RefCell<Requests>,
}

impl Teller {
    pub(crate) fn new(app: AppHandle, label: &str, id: &str) -> Rc<Self> {
        Rc::new(Self {
            app,
            label: label.to_owned(),
            id: id.to_owned(),
            seen: RefCell::new(Seen::default()),
            waits: RefCell::new(Waits::default()),
            requests: RefCell::new(Requests::default()),
        })
    }

    /// Tells the window `told`; a window gone meanwhile hears nothing.
    pub(crate) fn tell(&self, told: &Told) {
        let _gone = self.app.emit_to(self.label.as_str(), EVENT, told);
    }

    /// Tells the page's state now.
    pub(crate) fn tell_state(&self) {
        let state = self.seen.borrow().state();
        let id = self.id.clone();
        self.tell(&Told::Page(PageTold::State { id, state }));
    }

    /// The page did not load `url`, and why: said until the next load starts.
    pub(crate) fn unloaded(&self, url: &str, why: Unloaded) {
        self.seen.borrow_mut().unloaded(url, why);
        self.tell_state();
    }

    /// Back, answered here while the view still holds the page before a load that failed.
    pub(crate) fn returns(&self) -> bool {
        let returned = self.seen.borrow_mut().returns();
        if returned {
            self.tell_state();
        }
        returned
    }

    /// The page did not come, and why: said until the next load starts.
    fn failed(&self, url: Option<String>, why: Unloaded) {
        // A load only stopped (a file refused ends its load so) is no failure: the page shown stays.
        if failure_sentence(&why).is_some() {
            self.seen.borrow_mut().failed_at(url, why);
        } else {
            self.seen.borrow_mut().stopped();
        }
        self.tell_state();
    }

    /// The view came to a file: why no page came, or told beside the page it shows.
    fn file(&self, url: String, name: String) {
        let beside = self.seen.borrow_mut().file(&url, &name);
        self.tell_state();
        if beside {
            let id = self.id.clone();
            self.tell(&Told::Page(PageTold::File { id, url, name }));
        }
    }

    /// Where a find stands.
    pub(crate) fn found(&self, ask: u64, found: Found) {
        let id = self.id.clone();
        self.tell(&Told::Page(PageTold::Found { id, ask, found }));
    }

    /// What a pick came to, on the load the page shows now (the pick's script went with any
    /// load before).
    pub(crate) fn picked(&self, ask: u64, picked: Option<Picked>) {
        let id = self.id.clone();
        let epoch = self.seen.borrow().epoch();
        let picked = picked.map(|picked| PickedOn { picked, epoch });
        self.tell(&Told::Page(PageTold::Picked { id, ask, picked }));
    }

    /// A hands call `ask` is made on the load the page shows now, which is its word.
    pub(crate) fn calling(&self, ask: u64) -> Option<String> {
        let epoch = self.seen.borrow().epoch();
        let evicted = self.waits.borrow_mut().call(&self.id, ask, epoch.clone());
        self.tell_all(evicted);
        epoch
    }

    /// Whether `ask` still waits (a call told lost meanwhile does not).
    pub(crate) fn waits(&self, ask: u64) -> bool {
        self.waits.borrow().waits(ask)
    }

    /// What hands call `ask` came to; one that waits no more is not told again.
    pub(crate) fn answered(&self, ask: u64, outcome: Outcome) {
        let told = self.waits.borrow_mut().answered(&self.id, ask, outcome);
        self.tell_all(told);
    }

    /// An act of the hands begins.
    pub(crate) fn acting(&self) {
        self.requests.borrow_mut().acting(Instant::now());
    }

    /// Call `ask` waits for what the last act had the page ask its own site for: told once it came,
    /// at its longest, as the page goes on, or as the page ends.
    pub(crate) fn answers(self: &Rc<Self>, main: MainThreadMarker, ask: u64) {
        self.calling(ask);
        let longest = self.requests.borrow_mut().wait(ask, Instant::now());
        let Some(longest) = longest else {
            return self.answered(ask, Answers::None.into());
        };
        let teller = Rc::downgrade(self);
        after(main, longest, move || {
            if let Some(teller) = teller.upgrade()
                && teller.requests.borrow_mut().late(ask)
            {
                teller.answered(ask, Answers::Came.into());
            }
        });
    }

    /// The page asked for something.
    fn asked(&self, load: u64, method: &str, url: &str) {
        let seen = self.seen.borrow();
        self.requests
            .borrow_mut()
            .sent(seen.url(), load, (method, url), Instant::now());
    }

    /// Each of `asks`, whose wait for the page's answers is over, told how.
    fn over(&self, asks: Vec<u64>, how: Answers) {
        for ask in asks {
            self.answered(ask, how.into());
        }
    }

    /// A picture `ask` is being taken.
    pub(crate) fn shooting(&self, ask: u64) {
        let evicted = self.waits.borrow_mut().shot(&self.id, ask);
        self.tell_all(evicted);
    }

    /// What picture `ask` came to.
    pub(crate) fn shot(&self, ask: u64, shooting: Shooting) {
        let told = self.waits.borrow_mut().shot_taken(&self.id, ask, shooting);
        self.tell_all(told);
    }

    /// The page ends: everything that waits on it is told `why`.
    pub(crate) fn settle(&self, why: &str) {
        let told = self.waits.borrow_mut().ended(&self.id, why);
        self.tell_all(told);
    }

    /// A navigation committed: a new load, and every call made on another one told lost.
    fn committed(&self) {
        let waited = self.requests.borrow_mut().committed();
        self.over(waited, Answers::Gone);
        self.seen.borrow_mut().committed();
        let told = self.waits.borrow_mut().committed(&self.id);
        self.tell_all(told);
    }

    /// Tells each of `told`, outside any borrow.
    fn tell_all(&self, told: impl IntoIterator<Item = Told>) {
        for one in told {
            self.tell(&one);
        }
    }

    /// A post of one of Localix's scripts: a pick's end, where the element written about stands, or
    /// a hands call's reply.
    fn posted(&self, body: &str) {
        if let Some(posted) = posted_of(body) {
            match posted {
                Posted::Picked { ask, picked } => self.picked(ask, picked),
                Posted::Stands(stands) => {
                    let id = self.id.clone();
                    self.tell(&Told::Page(PageTold::Stands { id, stands }));
                }
            }
        } else if let Some(reply) = reply_of(body) {
            let told =
                self.waits
                    .borrow_mut()
                    .replied(&self.id, reply.ask, &reply.word, reply.outcome);
            self.tell_all(told);
        }
    }
}

/// The listener the native view holds: the teller it shares with the page's commands.
pub(crate) struct Heeded(pub(crate) Rc<Teller>);

impl Listener for Heeded {
    fn may_load(&self, url: &str) -> bool {
        allowed(url)
    }

    fn heard(&self, heard: Heard) {
        let teller = &self.0;
        match heard {
            Heard::Started => teller.seen.borrow_mut().started(),
            Heard::Committed => teller.committed(),
            Heard::Changed(facts) => {
                teller.seen.borrow_mut().changed(facts_of(facts));
                teller.tell_state();
            }
            Heard::Failed(failure) => {
                let why = Unloaded::Error {
                    domain: failure.domain,
                    code: failure.code,
                    said: failure.said,
                };
                teller.failed(failure.url, why);
            }
            Heard::Ended => {
                teller.failed(None, Unloaded::Ended);
                teller.settle("The page stopped working");
            }
            Heard::Window { url } => {
                if openable(&url) {
                    let id = teller.id.clone();
                    teller.tell(&Told::Page(PageTold::New { id, url }));
                }
            }
            Heard::Download { url, name } => teller.file(url, name),
            Heard::Asked { load, method, url } => teller.asked(load, &method, &url),
            Heard::Answered { load } => {
                let waited = teller.requests.borrow_mut().ended(load, Instant::now());
                teller.over(waited, Answers::Came);
            }
            Heard::Posted(body) => teller.posted(&body),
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
