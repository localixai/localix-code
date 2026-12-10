//! The stretch of a row the link under the pointer covers, which the view underlines while ⌘ is
//! held. The daemon answers what a cell links to (`linkAt`) but not where: the stretch is where
//! the address is written in the row around that cell, else the cell alone (a link a program
//! gave text of its own, OSC 8, whose stretch the contract does not carry).

use crate::surface::{Row, Span, Wide};

/// Where `uri` is written in `row` over `column`; the cell alone when it is not.
pub(in crate::terminal) fn stretch(row: &Row, uri: &str, column: u16) -> Span {
    let alone = Span {
        y: row.y,
        from: column,
        to: column,
    };
    if uri.is_empty() {
        return alone;
    }
    // The row's text a cell at a time (a blank one a space), with the byte each column starts at.
    let mut line = String::new();
    let mut starts: Vec<(usize, u16)> = vec![];
    for (x, cell) in row.cells.iter().enumerate() {
        if cell.wide == Wide::Tail {
            continue;
        }
        starts.push((line.len(), u16::try_from(x).unwrap_or(u16::MAX)));
        line.push_str(match row.text_of(cell) {
            "" => " ",
            text => text,
        });
    }
    let end = u16::try_from(row.cells.len()).unwrap_or(u16::MAX);
    starts.push((line.len(), end));
    let column_at = |byte: usize| {
        let at = starts.partition_point(|(start, _)| *start <= byte);
        starts.get(at.saturating_sub(1)).map_or(0, |(_, x)| *x)
    };
    let found = line.match_indices(uri).find_map(|(at, _)| {
        let from = column_at(at);
        let to = column_at(at + uri.len()).saturating_sub(1);
        (from <= column && column <= to).then_some(Span { y: row.y, from, to })
    });
    found.unwrap_or(alone)
}

#[cfg(test)]
#[path = "links_tests.rs"]
mod tests;
