//! A cell of a terminal's history and screen together, counted from the oldest row kept: where a
//! find's match starts and ends, and where a selection or a viewer's first row is pinned. It is
//! the numbering the scrollbar's `offset` uses, so the row a view starts at is `offset + y`.

/// A cell of the history and the screen, from the top of the history.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Place {
    /// The row, from the oldest kept.
    pub row: u64,
    /// The column.
    pub column: u16,
}
