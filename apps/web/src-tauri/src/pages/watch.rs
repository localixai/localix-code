//! One page on Android as the shell keeps it (TERM-136): what its view says (`heard.rs`) turned
//! into what its window is told (`told.rs`), as the Mac's teller does for WebKit's. The view
//! decides each navigation by the schemes the policy names (`policy.rs`); a new window it asked for
//! is opened as a page tab, a web address alone. Android has no world of its own for the app's
//! scripts, so the pick runs in the page's world and posts through a listener the page's own
//! scripts can see and post to as well: a post is heard while a pick waits, under that pick's ask,
//! from the main frame of the origin the page shows, read only when short enough and held to the
//! contract's limits (`evidence.rs`), and the chip's address and title are the page's own, never
//! the post's. Nothing here tells the person's tap from a post the page's scripts made. A pick
//! still waiting is given up (picked nothing) when another starts, when its document goes, when it
//! could not start and when the page's renderer ends, which is told as the page's end. A load only
//! stopped leaves what was said of the last one, such as a download refused, which ends its load
//! so. Pure.

use super::evidence::{Picked, Posted, posted_of};
use super::heard::{Heard, origin_of};
use super::policy::{Navigation, navigation};
use super::scripts::found_of;
use super::seen::Seen;
use super::state::{ANDROID_DOMAIN, ANDROID_GONE, Unloaded, failure_sentence};
use super::told::{PickedOn, Told};

/// The longest pick's post read: its evidence is a few thousand characters at most.
pub(crate) const MOST_POSTED: usize = 64 * 1024;

/// A page by its id, what it shows, and the pick under way in it.
#[derive(Debug)]
pub(crate) struct Watch {
    id: String,
    seen: Seen,
    picking: Option<u64>,
}

impl Watch {
    pub(crate) fn new(id: &str) -> Self {
        Self {
            id: id.to_owned(),
            seen: Seen::default(),
            picking: None,
        }
    }

    /// The address the page shows (Android makes a page anew at it).
    #[cfg(any(target_os = "android", test))]
    pub(crate) fn url(&self) -> &str {
        self.seen.url()
    }

    /// The person or the ui asks a load: a failure is said no more.
    pub(crate) fn going(&mut self) {
        self.seen.started();
    }

    /// `url` was not loaded, and why.
    pub(crate) fn unloaded(&mut self, url: &str, why: Unloaded) -> Told {
        self.seen.unloaded(url, why);
        self.state()
    }

    /// Where the find `ask` stands, from the find script's answer; nothing found without one.
    pub(crate) fn found(&self, ask: u64, answer: Option<&str>) -> Told {
        let found = answer.and_then(found_of).unwrap_or_default();
        Told::Found {
            id: self.id.clone(),
            ask,
            found,
        }
    }

    /// The pick `ask` starts; one that waited before is given up.
    pub(crate) fn picking(&mut self, ask: u64) -> Vec<Told> {
        let before = self.picking.replace(ask);
        before
            .map(|before| self.nothing_picked(before))
            .into_iter()
            .collect()
    }

    /// The pick `ask` could not start: given up, if it still waits.
    pub(crate) fn pick_failed(&mut self, ask: u64) -> Vec<Told> {
        if self.picking != Some(ask) {
            return Vec::new();
        }
        self.picking = None;
        vec![self.nothing_picked(ask)]
    }

    /// What the view said, as the window is told it.
    pub(crate) fn heard(&mut self, heard: Heard) -> Vec<Told> {
        match heard {
            Heard::Started => {
                self.seen.started();
                Vec::new()
            }
            Heard::Committed => {
                self.seen.committed();
                let gone = self.picking.take();
                gone.map(|ask| self.nothing_picked(ask))
                    .into_iter()
                    .collect()
            }
            Heard::Changed(facts) => {
                self.seen.changed(facts);
                vec![self.state()]
            }
            Heard::Failed { code, said } => {
                let domain = ANDROID_DOMAIN.to_owned();
                let why = Unloaded::Error { domain, code, said };
                // A load only stopped (a download refused ends its load so) is no reason of its
                // own: what was said stays.
                if failure_sentence(&why).is_some() {
                    self.seen.failed(why);
                } else {
                    self.seen.stopped();
                }
                vec![self.state()]
            }
            Heard::Download { url, name } => {
                let beside = self.seen.file(&url, &name);
                let mut told = vec![self.state()];
                if beside {
                    let id = self.id.clone();
                    told.push(Told::File { id, url, name });
                }
                told
            }
            Heard::Window { url } => match navigation(&url, true) {
                Navigation::NewTab(url) => vec![Told::New {
                    id: self.id.clone(),
                    url,
                }],
                Navigation::Here | Navigation::Refused => Vec::new(),
            },
            Heard::Posted { body, origin } => self.posted(&body, &origin).into_iter().collect(),
            Heard::Gone => {
                let mut told: Vec<Told> = self
                    .picking
                    .take()
                    .map(|ask| self.nothing_picked(ask))
                    .into_iter()
                    .collect();
                let why = Unloaded::Error {
                    domain: ANDROID_DOMAIN.to_owned(),
                    code: ANDROID_GONE,
                    said: String::new(),
                };
                let url = self.seen.url().to_owned();
                told.push(self.unloaded(&url, why));
                told
            }
        }
    }

    /// A pick's post: heard while a pick waits, under its ask, from the origin the page shows; its
    /// address and title are the page's own.
    fn posted(&mut self, body: &str, origin: &str) -> Option<Told> {
        if body.len() > MOST_POSTED {
            return None;
        }
        let shown = origin_of(self.seen.url())?;
        if origin_of(origin).as_ref() != Some(&shown) {
            return None;
        }
        let Posted::Picked { ask, picked } = posted_of(body)?;
        if self.picking != Some(ask) {
            return None;
        }
        self.picking = None;
        // The chip names the page this shows, whatever the post says: a script of the page could
        // have sent it.
        let shown = self.seen.state();
        let picked = picked.map(|picked| PickedOn {
            picked: Picked {
                url: shown.url,
                title: shown.title,
                ..picked
            },
            epoch: shown.epoch,
        });
        Some(Told::Picked {
            id: self.id.clone(),
            ask,
            picked,
        })
    }

    fn nothing_picked(&self, ask: u64) -> Told {
        Told::Picked {
            id: self.id.clone(),
            ask,
            picked: None,
        }
    }

    fn state(&self) -> Told {
        Told::State {
            id: self.id.clone(),
            state: self.seen.state(),
        }
    }
}

#[cfg(test)]
#[path = "watch_tests.rs"]
mod tests;
