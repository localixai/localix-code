//! A board inside a work session. The project's one board is a document of the session it was
//! opened from (a pane of its centre stack, never a row of the side) and filters to that session
//! by itself. These are the desk's ways of telling which session that is: the one the board's
//! pane is in, for the page and for what the person does on it; the one an agent's call comes
//! from, for the cards it adds or takes.

use serde_json::Value;

use super::board::Kept;
use super::{Call, Desk};

/// The name the side gives work session `id` when the person has named it `title` (or not).
pub(super) fn called(id: i64, title: Option<&str>) -> String {
    title.map_or_else(|| format!("Work Session {id}"), str::to_string)
}

impl Desk {
    /// The work session the board's pane `key` is in: its number and name, none when it is in no
    /// session (or has no pane here).
    pub(super) fn board_session(&self, key: &str) -> Option<(i64, String)> {
        let tab = self.work_tab_of(key)?;
        Some((tab.id, called(tab.id, tab.title.as_deref())))
    }

    /// The frame that shows `kept` now, inside the session its pane is in.
    pub(super) fn frame_of(&self, kept: &Kept) -> String {
        let session = self.board_session(&kept.key);
        kept.frame(session.as_ref().map(|(id, name)| (*id, name.as_str())))
    }

    /// `args` with the caller's work session as `work_session`: the terminal the call comes from, when
    /// it is in one. The board's cards take it as theirs; what a caller sent as `work_session` is
    /// never believed.
    pub(super) fn with_session(&self, call: &Call, args: &Value) -> Value {
        let mut args = args.clone();
        let Some(fields) = args.as_object_mut() else {
            return args;
        };
        fields.remove("work_session");
        if let Some(tab) = call.from.and_then(|key| self.work_tab_of(key)) {
            fields.insert("work_session".into(), Value::from(tab.id));
        }
        args
    }

    /// The session in sight when the person opens the board, or a new work session where the
    /// project has none: a board is a pane of a session, never a tab of its own.
    pub(super) fn session_for_board(&self, call: &Call, group: &str) -> Result<(), String> {
        if self.opens_in(call).is_some() {
            return Ok(());
        }
        self.work_session(call, group)
    }
}

#[cfg(test)]
#[path = "board_session_tests.rs"]
mod tests;
