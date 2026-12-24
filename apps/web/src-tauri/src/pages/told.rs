//! What a page tells the window that shows it (TERM-136), on every system: one event, `page`, of
//! six kinds the window's page reads (`tauri-pages.ts`, `Told`): the page's state as the ui reads
//! it (`state.rs`) with the load it shows (`epoch.rs`), an address the page asked a window for (the
//! ui opens it as a page tab), a file a page it shows led to (the person's browser can take it),
//! where a find stands, what was picked to comment on with the load it was picked on, and where the
//! element written about stands. A system whose pages carry the agent's hands tells their kinds beside
//! these (the Mac's `teller.rs`). Pure.

use serde::Serialize;

use super::evidence::{Picked, Stands};
use super::scripts::Found;
use super::state::PageState;

/// The event the window's page hears its pages by.
pub(crate) const EVENT: &str = "page";

/// What was picked, and the load of the page it was picked on (`PickedElement`).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub(crate) struct PickedOn {
    #[serde(flatten)]
    pub(crate) picked: Picked,
    pub(crate) epoch: Option<String>,
}

/// One thing a page tells its window.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum Told {
    /// Its state now.
    State { id: String, state: PageState },
    /// It asked for a window at `url`: the ui opens a page tab there.
    New { id: String, url: String },
    /// The page it shows led to a file, which pages do not keep: the page stays as it is.
    File {
        id: String,
        url: String,
        name: String,
    },
    /// Where the find `ask` stands.
    Found { id: String, ask: u64, found: Found },
    /// What the pick `ask` came to.
    Picked {
        id: String,
        ask: u64,
        picked: Option<PickedOn>,
    },
    /// Where the element a comment is written about stands now.
    Stands {
        id: String,
        #[serde(flatten)]
        stands: Stands,
    },
}

#[cfg(test)]
#[path = "told_tests.rs"]
mod tests;
