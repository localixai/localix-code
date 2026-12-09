//! One change block of a comparison, as the diff page names it to stage, unstage or revert
//! that block alone. localixd reads the comparison again and applies the block only when a run
//! of changed rows with exactly those lines is still at those numbers, so a page that showed an
//! older comparison never changes the wrong lines.

use serde::Deserialize;

/// A run of changed rows as the page names it: where it starts on each side, how many lines
/// each side has, and its lines, `-` removed and `+` added, in the comparison's order.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Block {
    pub(crate) old_start: u32,
    pub(crate) old_lines: u32,
    pub(crate) new_start: u32,
    pub(crate) new_lines: u32,
    pub(crate) lines: Vec<String>,
}
