//! The terminals the person asks for, as each way of asking starts one ("+" in a project, a
//! terminal restored, one put beside a pane): a session of localixd's in the project's folder,
//! its tab owned by the call that asked.

use crate::desk::ledger::Facts;
use crate::desk::{Call, Desk};

impl Desk {
    /// A terminal the person asked for with "+" in the project grouped as `group`, in the
    /// project's folder: their shell, or `command` (a coding agent's program) when it is one.
    pub(in crate::desk) fn person_terminal(
        &self,
        call: &Call,
        group: &str,
        command: &str,
    ) -> Result<(), String> {
        self.person_terminal_after(call, group, command, "")
    }

    /// `person_terminal`, titled `title` rather than by its command line (a long one).
    pub(in crate::desk) fn person_terminal_titled(
        &self,
        call: &Call,
        group: &str,
        command: &str,
        title: &str,
    ) -> Result<(), String> {
        (self.terminal_of_person(call, group, command, title, "")).map(drop)
    }

    /// `person_terminal`, its screen showing `before` first, dimmed: a terminal restored.
    pub(in crate::desk) fn person_terminal_after(
        &self,
        call: &Call,
        group: &str,
        command: &str,
        before: &str,
    ) -> Result<(), String> {
        (self.terminal_of_person(call, group, command, command, before)).map(drop)
    }

    /// The person's terminal, as each way of asking for one starts it: its tab's key.
    pub(in crate::desk) fn terminal_of_person(
        &self,
        call: &Call,
        group: &str,
        command: &str,
        title: &str,
        before: &str,
    ) -> Result<String, String> {
        self.terminal_placed(call, group, (command, title, before), None)
    }

    /// `terminal_of_person`, put on a side of a pane (`split`: its row and the side) in that
    /// pane's tab rather than a tab of its own: opened aside, and shown once it is there.
    pub(in crate::desk) fn terminal_placed(
        &self,
        call: &Call,
        group: &str,
        (command, title, before): (&str, &str, &str),
        split: Option<(crate::ledger::Row, crate::layout::geometry::Side)>,
    ) -> Result<String, String> {
        self.terminal_in(call, group, (command, title, before), (split, false))
    }

    pub(in crate::desk) fn terminal_in(
        &self,
        call: &Call,
        group: &str,
        parts: (&str, &str, &str),
        place: (
            Option<(crate::ledger::Row, crate::layout::geometry::Side)>,
            bool,
        ),
    ) -> Result<String, String> {
        self.terminal_with(call, group, parts, (place.0, place.1, false))
    }

    /// `terminal_in`; `quiet`, it joins the session of the pane `call` comes from out of focus,
    /// though the person asked for it (`Facts::quiet`).
    pub(in crate::desk) fn terminal_with(
        &self,
        call: &Call,
        group: &str,
        (command, title, before): (&str, &str, &str),
        (split, work, quiet): (
            Option<(crate::ledger::Row, crate::layout::geometry::Side)>,
            bool,
            bool,
        ),
    ) -> Result<String, String> {
        let aside = split.is_some() || (work && call.from.is_some());
        // An agent's own command, as "+" starts it, names the new session itself: its terminal
        // knows which one it runs from the start.
        let pinned = crate::browser::agent_pinned(command);
        let command = pinned.as_deref().unwrap_or(command);
        let (id, _) = self.start_session(command, call.cwd, call.vars, (group, aside), before)?;
        let facts = Facts {
            title,
            cwd: Some(call.cwd),
            command: Some(command).filter(|command| !command.is_empty()),
            split,
            work,
            quiet,
            ..Facts::default()
        };
        let key = format!("t{id}");
        self.own(&key, call, crate::ledger::Kind::Terminal, facts);
        // Its agent, if one is in front already, is kept now that its pane has a row.
        self.agent_fronted(id);
        // Put beside a pane, it is in sight once its tab holds it: the person asked for it, so
        // it takes the keys as their own click on it would.
        if let (Some(_), Some(browser)) = (split, &self.browser) {
            browser.click(&format!("show {key}"));
        }
        Ok(key)
    }
}
