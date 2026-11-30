//! What the desk keeps of a pane to open it again as it was: what a tab of a kind shows (a chat's
//! session) and a terminal's screen and folder, each written to its row of the ledger.

use crate::ledger::{self, Row};

use super::super::Desk;

impl Desk {
    /// Tab `key` of a kind shows `shown` now (`kind::Tab::keep`): kept with its pane, what it
    /// opens again on after a restart.
    pub(in crate::desk) fn keep_shown(&self, key: &str, shown: Option<&str>) {
        let Some(row) = crate::lock(&self.ledger).get(key).map(|(row, _)| *row) else {
            return;
        };
        if let Err(why) = (self.feed.store()).write(|tx| ledger::shows(tx, row, shown)) {
            log::warn!("what tab {key} shows was not kept: {why}");
        }
    }

    /// Terminal `key`'s screen kept, for when it is restored.
    fn keep_screen(&self, key: &str) {
        let row = crate::lock(&self.ledger).get(key).map(|(row, _)| *row);
        if let (Some(row), Some(session)) = (row, self.session_of(key)) {
            self.keep_screen_of(key, row, &session);
        }
    }

    /// The session of terminal `key`, while it has one.
    pub(in crate::desk) fn session_of(
        &self,
        key: &str,
    ) -> Option<std::sync::Arc<crate::terminal::Session>> {
        let id = key
            .strip_prefix('t')
            .and_then(|id| id.parse::<u32>().ok())?;
        crate::lock(&self.sessions).get(&id).cloned()
    }

    /// Terminal `key`'s screen, as `session` shows it now, kept in row `row`, and the folder its
    /// shell is in now: where it opens again.
    pub(super) fn keep_screen_of(&self, key: &str, row: Row, session: &crate::terminal::Session) {
        // Masked: a secret a call typed in is on the screen as typed, and no value outlives the run.
        let (text, now) = (self.vault.mask(&session.text()), crate::board::now());
        let folder = session.folder();
        let kept = (self.feed.store()).write(|tx| {
            ledger::keep_screen(tx, row, &text, now)?;
            folder.map_or(Ok(()), |folder| ledger::moved(tx, row, None, &folder))
        });
        if let Err(why) = kept {
            log::warn!("terminal {key}'s screen was not kept: {why}");
        }
    }

    /// Every open terminal's screen kept: the app quits, and opens them again next time.
    pub(in crate::desk) fn keep_screens(&self) {
        let keys: Vec<String> = crate::lock(&self.ledger).keys().cloned().collect();
        for key in keys {
            self.flush_title(&key);
            self.keep_screen(&key);
        }
    }
}
