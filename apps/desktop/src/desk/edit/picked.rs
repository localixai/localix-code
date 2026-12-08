//! A file the person picked in the project's tree, opened as its kind asks: text in an
//! editor's tab; a picture written as text, and what no editor takes, in the app the system
//! opens it with. Only a file the person picked is handed to another app.

use std::path::Path;

use crate::desk::{Call, Desk};

impl Desk {
    /// The file at `path` opened for the person, who picked it in the project's tree: text in
    /// an editor's tab, which joins the session they look at (beside.rs) where their call names
    /// no pane, at place `at` when one is named; a picture written as text, and what no editor
    /// takes (a picture, a film, an archive), in the app the system opens it with.
    pub(in crate::desk) fn person_file(
        &self,
        call: &Call,
        path: &Path,
        at: Option<crate::editor::At>,
    ) -> Result<(), String> {
        let inside = (path.canonicalize()).map_err(|why| format!("{}: {why}", path.display()))?;
        let outside = || {
            if let Some(browser) = self.browser.as_ref() {
                browser.outside(&inside);
            }
            Ok(())
        };
        if crate::browser::drawn(&inside) {
            return outside();
        }
        match self.open_file(call, &inside, at) {
            Ok(_) => Ok(()),
            Err(not) if not.outside => outside(),
            Err(not) => Err(not.why),
        }
    }

    /// The file at `path` opened for the person as its text, in an editor's tab: the second
    /// way of a picture written as text.
    pub(in crate::desk) fn person_text(&self, call: &Call, path: &Path) -> Result<(), String> {
        let inside = (path.canonicalize()).map_err(|why| format!("{}: {why}", path.display()))?;
        (self.open_file(call, &inside, None))
            .map(drop)
            .map_err(|not| not.why)
    }
}

#[cfg(test)]
#[path = "picked_tests.rs"]
mod tests;
