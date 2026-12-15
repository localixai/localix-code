//! Localix's own scripts in a page (TERM-136), each run in Localix's content world and never the
//! page's: find in page (`scripts/find.js`) and the pick of an element to comment on
//! (`scripts/pick.js`), the call made from the ui's ask, and their answers read back. The
//! message handler their posts reach is registered in that world alone, so no script of the
//! page can post to it. Pure: the native view runs and hears them.

use serde::{Deserialize, Serialize};

const FIND: &str = include_str!("scripts/find.js");
const PICK: &str = include_str!("scripts/pick.js");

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

/// The element picked and the page's address.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Picked {
    pub(crate) element: String,
    pub(crate) url: String,
}

/// What Localix's own scripts post to the native side.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum Posted {
    /// A pick ended: what was picked, or null when the person gave up.
    Picked { ask: u64, picked: Option<Picked> },
}

/// The find's call for `ask`.
pub(crate) fn find_call(ask: &FindAsk) -> String {
    let ask = serde_json::to_string(ask).unwrap_or_else(|_| r#"{"type":"close"}"#.to_owned());
    format!("{FIND}({ask})")
}

/// The pick's call, its answer posted under `ask`.
pub(crate) fn pick_call(ask: u64) -> String {
    format!("{PICK}({ask})")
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

/// What a script posted; none when it is nothing of ours. A picked element and its address are
/// held to a sentence's length, as the comment's note carries them.
pub(crate) fn posted_of(body: &str) -> Option<Posted> {
    let Posted::Picked { ask, picked } = serde_json::from_str(body).ok()?;
    let picked = picked.map(|picked| Picked {
        element: clipped(&picked.element, 300),
        url: clipped(&picked.url, 2000),
    });
    Some(Posted::Picked { ask, picked })
}

/// `text` cut to at most `most` characters.
fn clipped(text: &str, most: usize) -> String {
    text.chars().take(most).collect()
}

#[cfg(test)]
#[path = "scripts_tests.rs"]
mod tests;
