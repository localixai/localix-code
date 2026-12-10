//! Where an event leads: what the person is taken to when they click it, in the list or on its
//! system notice. A source names the thing itself (a tab, a board, a page), never
//! how it is reached; here, once, the thing is found in the window or opened in it. A new kind
//! of thing is a variant and its arm in `lead`, and every source may then lead to it.

use std::sync::Arc;

use crate::browser::Asked;
use crate::desk::Desk;

/// What an event leads to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(in crate::desk::center) enum Leads {
    /// A tab that is open: in front.
    Tab(String),
    /// The board of the project grouped so: in front, opened again if it was closed.
    Board(String),
    /// A page on the web, opened as the window opens a link.
    Web(String),
}

impl Desk {
    /// The person is taken where `leads` says.
    pub(in crate::desk::center) fn lead(self: &Arc<Self>, leads: Leads) {
        match leads {
            Leads::Tab(key) => {
                if let Some(browser) = &self.browser {
                    let _ = browser.reveal(&key);
                }
            }
            Leads::Board(group) => self.person_asked(&group, Asked::Board),
            Leads::Web(url) => {
                if let Some(browser) = &self.browser {
                    browser.link(&url);
                }
            }
        }
    }
}

#[cfg(test)]
#[path = "leads_tests.rs"]
mod tests;
