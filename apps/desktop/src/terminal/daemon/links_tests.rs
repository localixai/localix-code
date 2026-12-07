//! A link's stretch: where its address is written around the cell, else the cell.

use super::stretch;
use crate::surface::{Cell, Row, Span, Wide};

/// A row at `y` of `text`, a character a cell, `日` two cells wide.
fn row(y: u16, text: &str) -> Row {
    let mut row = Row {
        y,
        ..Row::default()
    };
    for c in text.chars() {
        let from = u32::try_from(row.text.len()).unwrap();
        row.text.push(c);
        let len = u16::try_from(c.len_utf8()).unwrap();
        let wide = if c == '日' { Wide::Wide } else { Wide::Narrow };
        row.cells.push(Cell {
            from,
            len,
            wide,
            ..Cell::default()
        });
        if wide == Wide::Wide {
            row.cells.push(Cell {
                wide: Wide::Tail,
                ..Cell::default()
            });
        }
    }
    row
}

#[test]
fn an_address_is_underlined_where_it_is_written_over_the_cell() {
    let line = row(3, "日 a.md and a.md");
    assert_eq!(
        stretch(&line, "a.md", 4),
        Span {
            y: 3,
            from: 3,
            to: 6
        }
    );
    assert_eq!(
        stretch(&line, "a.md", 14),
        Span {
            y: 3,
            from: 12,
            to: 15
        }
    );
}

#[test]
fn a_link_not_written_there_is_its_cell_alone() {
    let line = row(0, "click here");
    assert_eq!(
        stretch(&line, "https://example.com", 2),
        Span {
            y: 0,
            from: 2,
            to: 2
        }
    );
}
