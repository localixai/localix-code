//! Reopen a project's panes from the ledger, preserving their rows and layout.

use std::collections::HashSet;

use super::{Call, Desk};
use crate::ledger::{self, Kind, Row};
use crate::projects::ProjectId;

/// What this run knows of the tabs the run before left open.
#[derive(Debug, Default)]
pub(super) struct Past {
    /// The projects that have had a tab this run: what another run left open in them is past.
    pub(super) begun: HashSet<ProjectId>,
    /// The projects whose tabs are being opened again right now.
    pub(super) restoring: HashSet<ProjectId>,
}

impl Desk {
    /// Pane `row` of the history opened again for the person, as `call` (of the project the
    /// window keys `group`).
    pub(super) fn again(&self, call: &Call, group: &str, row: Row) -> Result<(), String> {
        let tab = (self.feed.store().read(|db| ledger::get(db, row)))?
            .ok_or("that tab is no longer in the history")?;
        self.again_tab(call, group, &tab)
    }

    /// The person went to `call`'s project, which has no tab open: what it had open when the
    /// app last quit opens again, the same panes in the same tabs, places and splits. Nothing
    /// left, nothing opens: the window offers its start of a new tab.
    pub(super) fn reopen_project(&self, call: &Call, group: &str) -> Result<(), String> {
        // Asked for twice in a row (the window as it opens, the person as they go there), it
        // runs once: the second would open what the first has not got to yet.
        if !crate::lock(&self.past).restoring.insert(call.project.id) {
            return Ok(());
        }
        let done = self.reopen_left(call, group);
        crate::lock(&self.past).restoring.remove(&call.project.id);
        done
    }

    /// `call`'s project opened again as the window does when the person goes to it: for tests,
    /// which have no person to go there.
    ///
    /// # Errors
    /// As the window's own reopening.
    #[cfg(feature = "test-server")]
    pub fn reopen_for(&self, call: &Call) -> Result<(), String> {
        self.reopen_project(call, &crate::projects::key(call.project.id))
    }

    fn reopen_left(&self, call: &Call, group: &str) -> Result<(), String> {
        let open: HashSet<Row> = (crate::lock(&self.ledger).values())
            .map(|(row, _)| *row)
            .collect();
        let project = call.project.id;
        let (left, order) = (self.feed.store()).read(|db| {
            let left = ledger::left_open(db, project)?;
            Ok((left, Self::panes_in_order(db, project)?))
        })?;
        let mut left: Vec<ledger::Pane> = (left.into_iter())
            .filter(|tab| !open.contains(&tab.row))
            .collect();
        if left.is_empty() {
            return Ok(());
        }
        left.sort_by_key(|tab| order.iter().position(|row| *row == tab.row));
        // They are this run's now: nothing of the project's closes as the first of them opens.
        crate::lock(&self.past).begun.insert(project);
        // A file has one tab in its project: a second row of the same file opens nothing.
        let mut files = HashSet::new();
        for tab in &left {
            let twice = tab.kind == Kind::File && !files.insert(tab.cwd.clone());
            let opened = match twice {
                true => Err("its file has a tab already".to_string()),
                false => self.again_tab(call, group, tab),
            };
            if let Err(why) = opened {
                log::warn!("a tab of {} did not open again: {why}", call.project.name);
                let now = crate::board::now();
                let closed = self.feed.write(|write| {
                    ledger::close(write.tx(), tab.row, now)?;
                    let ledger = crate::feed::Entity::Ledger { project };
                    write.record(&ledger, crate::feed::Op::Upserted)?;
                    Self::unplace_pane(write, tab.row, now)
                });
                if let Err(why) = closed {
                    log::warn!("it stays open in the ledger: {why}");
                }
            }
        }
        Ok(())
    }

    /// The pane `tab` opened again for the person: their shell in a terminal's folder (its
    /// program is not run again), the board, a file in its editor. It is the same pane as
    /// before: its row, its history, its place in its tab.
    fn again_tab(&self, call: &Call, group: &str, tab: &ledger::Pane) -> Result<(), String> {
        let call = &Call {
            again: Some(tab.row),
            ..*call
        };
        match tab.kind {
            // A page of the built-in browser there was: pages open in Chrome now, and the app
            // keeps none of them.
            Kind::Page => Ok(()),
            Kind::Terminal => {
                let cwd = (tab.cwd.clone())
                    .filter(|cwd| cwd.is_dir())
                    .unwrap_or_else(|| call.cwd.to_path_buf());
                let before = (self.feed.store().read(|db| ledger::screen(db, tab.row)))
                    .ok()
                    .flatten()
                    .unwrap_or_default();
                let call = &Call { cwd: &cwd, ..*call };
                self.terminal_of_person(call, group, "", "", &before)
                    .map(drop)
            }
            Kind::Board => (self.board(call, &serde_json::json!({"op": "show"})))
                .map(|_| ())
                .map_err(|failure| failure.message().to_string()),
            Kind::Made(name) => {
                let kind = (self.made.kinds.iter())
                    .find(|kind| kind.about().id == name)
                    .ok_or_else(|| format!("this build has no kind of tab `{name}`"))?;
                // A tab that showed a file opens with it again; a comparison kept with none (from
                // a run before the file was kept) has nothing to show, and is let go.
                let mut args = match tab.cwd.as_deref() {
                    Some(path) => serde_json::json!({"path": path}),
                    None if kind.compares() => return Err("its file was not kept".into()),
                    None => serde_json::json!({}),
                };
                // What it showed of its own (a chat's session), to open again on.
                if let Some(kept) = tab.url.as_deref().filter(|kept| !kept.is_empty()) {
                    args["kept"] = kept.into();
                }
                (self.made(call, kind.about(), &args))
                    .map(|_| ())
                    .map_err(|failure| failure.message().to_string())
            }
            Kind::File => {
                let path = tab.cwd.as_deref().ok_or("its file was not kept")?;
                (self.open_file(call, path, None))
                    .map(drop)
                    .map_err(|not| not.why)
            }
        }
    }
}
