//! The terminal's one selection, and its text as it is copied: wrapped lines joined, trailing
//! spaces left out. What is selected is a viewer's to say, by two places (`anchor.rs`).

use std::ptr;

use ghostty_vt_sys as vt;

use super::{Core, Refused, done};

impl Core {
    /// The selection becomes `selection` (none clears it).
    pub(super) fn set_selection(&mut self, selection: Option<&vt::Selection>) {
        let value: *const vt::Selection = selection.map_or(ptr::null(), ptr::from_ref);
        // SAFETY: the terminal copies the selection, or clears it for null.
        let _ = unsafe {
            vt::ghostty_terminal_set(self.term, vt::TerminalOption::SELECTION, value.cast())
        };
    }

    /// The selected text as it is copied: wrapped lines joined, each line's trailing spaces left
    /// out; none when nothing is selected.
    #[must_use]
    pub(crate) fn selection_text(&self) -> Option<String> {
        let mut selection = super::anchor::empty();
        let out: *mut vt::Selection = &raw mut selection;
        // SAFETY: the selection is written as the type `out` points to, when there is one.
        let read =
            unsafe { vt::ghostty_terminal_get(self.term, vt::TerminalData::SELECTION, out.cast()) };
        done(read, "the selection").ok()?;
        let text = self.copied(&selection).ok()?;
        (!text.is_empty()).then_some(text)
    }

    fn copied(&self, selection: &vt::Selection) -> Result<String, Refused> {
        let formatter = self.formatter(true)?;
        let trim = true;
        let trimmed: *const bool = &raw const trim;
        // SAFETY: the option takes a bool, read during the call.
        let set = unsafe {
            vt::ghostty_formatter_set(formatter, vt::FormatterOption::TRIM, trimmed.cast())
        };
        let text =
            done(set, "a formatter's option").map(|()| super::text::format(formatter, selection));
        // SAFETY: made above, freed once.
        unsafe { vt::ghostty_formatter_free(formatter) };
        text
    }
}

#[cfg(test)]
#[path = "select_tests.rs"]
mod tests;
