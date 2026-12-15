//! Localix's own scripts in a page (TERM-136), each run in Localix's content world and never the
//! page's: find in page (`scripts/find.js`) and the pick of an element to comment on
//! (`scripts/pick.js`, its evidence taken by `scripts/evidence.js`), the call made from the ui's ask, and the find's answer read back (the
//! pick's is `evidence.rs`). The
//! message handler their posts reach is registered in that world alone, so no script of the
//! page can post to it. Pure: the native view runs and hears them.

use serde::{Deserialize, Serialize};

const FIND: &str = include_str!("scripts/find.js");
const PICK: &str = include_str!("scripts/pick.js");
const EVIDENCE: &str = include_str!("scripts/evidence.js");

/// A step of find in page, as the ui asks it (`FindAsk`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub(crate) enum FindAsk {
    /// A new query: the first match from the top.
    #[serde(rename_all = "camelCase")]
    Query { text: String, match_case: bool },
    /// The match above (`back`) or below the one shown.
    Step { back: bool },
    /// The end of the find, its marks cleared.
    Close,
}

/// Where a find stands (`Found`): the match shown from 1, and how many, up to a thousand.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Found {
    pub(crate) at: u32,
    pub(crate) total: u32,
}

/// The most matches a find counts.
const MOST_FOUND: u32 = 1000;

/// The find's call for `ask`.
pub(crate) fn find_call(ask: &FindAsk) -> String {
    let ask = serde_json::to_string(ask).unwrap_or_else(|_| r#"{"type":"close"}"#.to_owned());
    format!("{FIND}({ask})")
}

/// The pick's call, its answer posted under `ask`, the element's evidence taken by `evidence.js`.
pub(crate) fn pick_call(ask: u64) -> String {
    format!("{PICK}({ask}, {EVIDENCE})")
}

/// The find's answer, held to what the ui may be told; none when it is no answer of the find.
pub(crate) fn found_of(answer: &str) -> Option<Found> {
    let found: Found = serde_json::from_str(answer).ok()?;
    let total = found.total.min(MOST_FOUND);
    Some(Found {
        at: found.at.min(total),
        total,
    })
}

#[cfg(test)]
#[path = "scripts_tests.rs"]
mod tests;
