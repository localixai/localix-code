//! The core's screen read as text by its own formatter: the rows in view a line each (each wide
//! character and each character with what combines with it once, the lines a box is drawn with
//! as the box characters they show, trailing spaces and the blank rows at the end left out); and
//! the same with a line that wrapped joined whole, to look in; and the link a cell is part of
//! (OSC 8).

use std::ptr;

use ghostty_vt_sys as vt;

use super::{Core, Refused, done};

impl Core {
    /// A formatter of plain text over this terminal, trimmed; `unwrap`, a line that wrapped comes
    /// out whole.
    pub(super) fn formatter(&self, unwrap: bool) -> Result<vt::Formatter, Refused> {
        let mut formatter: vt::Formatter = ptr::null_mut();
        // SAFETY: a null allocator is the library's default; `formatter` is written on success.
        let made = unsafe {
            vt::ghostty_formatter_terminal_new(ptr::null(), &raw mut formatter, self.term)
        };
        done(made, "to make a formatter")?;
        let value: *const bool = &raw const unwrap;
        // SAFETY: the option takes a bool, read during the call.
        let set = unsafe {
            vt::ghostty_formatter_set(formatter, vt::FormatterOption::UNWRAP, value.cast())
        };
        if let Err(refused) = done(set, "a formatter's option") {
            // SAFETY: made above, never handed out.
            unsafe { vt::ghostty_formatter_free(formatter) };
            return Err(refused);
        }
        Ok(formatter)
    }

    /// The rows in view as plain text, a line each: trailing spaces and the blank rows at the end
    /// left out, as the screen shows them (a line that wrapped is a line a row).
    #[must_use]
    pub(crate) fn text(&self) -> String {
        self.read(self.plain)
    }

    /// The rows in view as text to look in: a row that wraps on to the next is joined to it with
    /// no line break and its spaces kept, so a text that crosses the pane's edge is found whole;
    /// each line's trailing spaces and the blank lines at the end left out.
    #[must_use]
    pub(crate) fn search_text(&self) -> String {
        self.read(self.joined)
    }

    /// The rows in view as `formatter` makes them, trailing line breaks and spaces left out.
    fn read(&self, formatter: vt::Formatter) -> String {
        let last = u32::from(self.size().0.saturating_sub(1));
        let text = self.rows_text(formatter, vt::PointTag::ACTIVE, 0, last);
        text.trim_end_matches(['\n', ' ']).to_string()
    }

    /// The link (OSC 8) the cell at `row` and `column` of the rows in view is part of, from 0.
    #[must_use]
    pub(crate) fn hyperlink_at(&self, row: u16, column: u16) -> Option<String> {
        let at = self.viewport_cell(row, column)?;
        let mut room = 0usize;
        // SAFETY: with no buffer the call only says how much room the address takes.
        let _ = unsafe {
            vt::ghostty_grid_ref_hyperlink_uri(&raw const at, ptr::null_mut(), 0, &raw mut room)
        };
        if room == 0 {
            return None;
        }
        let mut uri = vec![0u8; room];
        let mut written = 0usize;
        // SAFETY: `uri` has the room asked for; the reference was read just now.
        let read = unsafe {
            vt::ghostty_grid_ref_hyperlink_uri(
                &raw const at,
                uri.as_mut_ptr(),
                room,
                &raw mut written,
            )
        };
        done(read, "a link").ok()?;
        uri.truncate(written);
        String::from_utf8(uri).ok().filter(|uri| !uri.is_empty())
    }

    /// The rows `first` to `last`, counted as `tag` says, as `formatter` (made over this terminal)
    /// makes them: a line a row or a line a program printed, blank rows as empty lines; nothing
    /// off the grid.
    pub(super) fn rows_text(
        &self,
        formatter: vt::Formatter,
        tag: vt::PointTag::Type,
        first: u32,
        last: u32,
    ) -> String {
        let (Some(start), Some(end)) = (
            self.grid_ref(tag, first, 0),
            self.grid_ref(tag, last, self.size().1.saturating_sub(1)),
        ) else {
            return String::new();
        };
        let rows = vt::Selection {
            start,
            end,
            rectangle: false,
        };
        format(formatter, &rows)
    }

    /// The last `lines` lines of the history and the screen together, as plain text a row a line,
    /// with each row's trailing spaces and the blank rows under the last one written left out:
    /// what a person reads back of a terminal, to hand an agent.
    pub(crate) fn last_lines(&self, lines: usize) -> String {
        let total: usize = self.get(vt::TerminalData::TOTAL_ROWS);
        // The screen's blank rows at the end are read too, then left out.
        let wanted = lines.saturating_add(usize::from(self.size().0));
        let (first, last) = (total.saturating_sub(wanted), total.saturating_sub(1));
        let (Ok(first), Ok(last)) = (u32::try_from(first), u32::try_from(last)) else {
            return String::new();
        };
        let text = self.rows_text(self.plain, vt::PointTag::SCREEN, first, last);
        let mut rows: Vec<&str> = text.split('\n').map(str::trim_end).collect();
        while rows.last().is_some_and(|row| row.is_empty()) {
            rows.pop();
        }
        rows[rows.len().saturating_sub(lines)..].join("\n")
    }

    /// The cell at `row` and `column` of what the view shows (scrolled into history or not).
    pub(super) fn viewport_cell(&self, row: u16, column: u16) -> Option<vt::GridRef> {
        self.grid_ref(vt::PointTag::VIEWPORT, u32::from(row), column)
    }

    /// The cell at `row` and `column` of the history and screen together, from the top.
    pub(super) fn screen_cell(&self, row: u32, column: u16) -> Option<vt::GridRef> {
        self.grid_ref(vt::PointTag::SCREEN, row, column)
    }

    /// The cell at `row` and `column`, counted as `tag` says.
    fn grid_ref(&self, tag: vt::PointTag::Type, row: u32, column: u16) -> Option<vt::GridRef> {
        let mut cell = vt::GridRef::default();
        // SAFETY: `cell` is written on success; the reference is read before the terminal changes.
        let found = unsafe {
            vt::ghostty_terminal_grid_ref(self.term, point(tag, row, column), &raw mut cell)
        };
        done(found, "a cell").ok().map(|()| cell)
    }
}

/// The library's point at `row` and `column`, counted as `tag` says.
pub(super) fn point(tag: vt::PointTag::Type, row: u32, column: u16) -> vt::Point {
    vt::Point {
        tag,
        value: vt::PointValue {
            coordinate: vt::PointCoordinate { x: column, y: row },
        },
    }
}

/// How many cells `c` takes.
pub(super) fn width(c: char) -> u16 {
    // SAFETY: a pure function of the code point.
    u16::from(unsafe { vt::ghostty_unicode_codepoint_width(u32::from(c)) })
}

/// What `formatter` makes of `selection`; nothing where the library refuses.
pub(super) fn format(formatter: vt::Formatter, selection: &vt::Selection) -> String {
    let value: *const vt::Selection = selection;
    // SAFETY: the selection is copied by the formatter, and is of this terminal as it is now.
    let set = unsafe {
        vt::ghostty_formatter_set(formatter, vt::FormatterOption::SELECTION, value.cast())
    };
    if done(set, "a selection").is_err() {
        return String::new();
    }
    let mut room = 0usize;
    // SAFETY: with no buffer the call only says how much room the text takes.
    let _ =
        unsafe { vt::ghostty_formatter_format_buf(formatter, ptr::null_mut(), 0, &raw mut room) };
    if room == 0 {
        return String::new();
    }
    let mut text = vec![0u8; room];
    let mut written = 0usize;
    // SAFETY: `text` has the room the library asked for, and lives through the call.
    let made = unsafe {
        vt::ghostty_formatter_format_buf(formatter, text.as_mut_ptr(), room, &raw mut written)
    };
    if done(made, "to format the screen").is_err() {
        return String::new();
    }
    text.truncate(written);
    String::from_utf8(text)
        .unwrap_or_else(|error| String::from_utf8_lossy(error.as_bytes()).into_owned())
}
