//! Localix's own scripts in a page (TERM-136): find in page (`scripts/find.js`) and the pick of an
//! element to comment on (`scripts/pick.js`, its evidence taken by `scripts/evidence.js`; let go of
//! by `scripts/unpick.js`), the person's comments shown where they are (`scripts/marks.js`), the call made from the ui's ask, and the find's answer read back (the
//! pick's is `evidence.rs`). On the Mac they run in Localix's content world, never the page's, and
//! the message handler their posts reach is registered in that world alone. Android has no such
//! world: they run in the page's, whose own scripts share it, see what they do and can send a pick
//! of their own; the shell hears a post only from the page's main frame and origin while a pick
//! waits, and takes the chip's address and title from the page it shows (`watch.rs`). Pure: the
//! native view runs and hears them.

use serde::{Deserialize, Serialize};

#[cfg(any(target_os = "macos", test))]
use super::geometry::Rect;

const FIND: &str = include_str!("scripts/find.js");
const PICK: &str = include_str!("scripts/pick.js");
/// Lets go of the pick under way, whose own post then says nothing was picked.
pub(crate) const UNPICK: &str = include_str!("scripts/unpick.js");
const MARKS: &str = include_str!("scripts/marks.js");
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

/// The pick's call, its answer posted under `ask` through `post` (the system's own channel back,
/// a function of the post's text), the element's evidence taken by `evidence.js`.
pub(crate) fn pick_call(ask: u64, post: &str) -> String {
    format!("{PICK}({ask}, {EVIDENCE}, {post})")
}

/// The numbers of the person's comments in a page, and the element being written about.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Marks {
    marks: Vec<Mark>,
    /// Its selector; none while nothing is written.
    on: Option<String>,
}

/// One comment's number and the element it is on.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Mark {
    n: u32,
    selector: String,
}

/// The call that shows `marks` in the page, in the place of those before; where the element written
/// about stands is posted through `post`, or nowhere (`null`).
pub(crate) fn marks_call(marks: &Marks, post: &str) -> String {
    let marks =
        serde_json::to_string(marks).unwrap_or_else(|_| r#"{"marks":[],"on":null}"#.to_owned());
    format!("{MARKS}({marks}, {post})")
}

/// The call that tells the page what of it the ui stands over, in its own CSS pixels: the pick marks
/// nothing there.
#[cfg(any(target_os = "macos", test))]
pub(crate) fn cover_call(covers: &[Rect]) -> String {
    let covers = serde_json::to_string(covers).unwrap_or_else(|_| "[]".to_owned());
    format!("globalThis.localixCovers = {covers}; 'covered'")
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
