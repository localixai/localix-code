//! Every tab is a work session (docs/windows.md): what a pane needs besides joining the one it
//! was asked from (beside.rs). A new session's first pane; the session a document of the
//! person's asked from none joins, and the session of its own an agent's gets; and a session's
//! documents closed with its last terminal.

use std::sync::Arc;

use super::beside::{Beside, is};
use super::layout::told;
use super::{Call, Desk};
use crate::feed::{Entity, Write};
use crate::layout::{self, WindowId, WorkspaceId};
use crate::ledger::{Kind, Row};
use crate::projects::ProjectId;

#[path = "work_surface.rs"]
pub(super) mod work_surface;

impl Desk {
    /// Pane `pane` of `project`, the first of a new work session opened in `window` (none: the
    /// first), in its role (`work_surface::lone`: a terminal in the centre's stack where
    /// `stacked`). The window shows that session when `shown` (the person's own); an agent's
    /// leaves it as it was. Nothing when the pane is in a tab already (one kept across a
    /// restart).
    pub(super) fn place_work(
        write: &Write<'_, '_>,
        pane: Row,
        (project, window): (ProjectId, Option<WindowId>),
        (shown, stacked): (bool, bool),
        now: u64,
    ) -> Result<(), String> {
        if layout::tab_of(write.tx(), pane)?.is_some() {
            return Ok(());
        }
        let workspace = Self::workspace_for(write, project, now, window)?;
        let tree = work_surface::lone(write.tx(), pane, stacked)?;
        // The person's is the pane in use; an agent's is in sight, no one's focus yet.
        let focused = shown.then_some(pane);
        let tab = layout::open_tab(write.tx(), workspace, &tree, focused, None, now)?;
        if shown {
            layout::show_tab(write.tx(), workspace, Some(tab))?;
        }
        told(write, &[Entity::Workspace { id: workspace }])
    }

    /// Pane `pane` of `project`, asked from no session (or from a tab that takes none), opened
    /// in `window` (none: the first). The person's joins the session of its workspace they
    /// look at, else the last (`session_in`), and the panes that session's tab had are the
    /// answer. An agent's, or one with no session to join, is the first of a work session of
    /// its own: what is opened outside a session never lands in the one in sight. Nothing when
    /// it is in a tab already (one kept across a restart).
    pub(super) fn place_loose(
        write: &Write<'_, '_>,
        pane: Row,
        place: (ProjectId, Option<WindowId>),
        person: bool,
        now: u64,
    ) -> Result<Option<Vec<Row>>, String> {
        if layout::tab_of(write.tx(), pane)?.is_some() {
            return Ok(None);
        }
        let workspace = Self::workspace_for(write, place.0, now, place.1)?;
        let session = match person {
            true => session_in(write.tx(), workspace)?,
            false => None,
        };
        if let Some(anchor) = session {
            let joined = Self::place_beside(write, pane, Beside { anchor, person }, now)?;
            if joined.is_some() {
                return Ok(joined);
            }
        }
        Self::place_work(write, pane, place, (false, true), now)?;
        Ok(None)
    }

    /// The session a document `call` asks from no session would join, as the layout is now.
    pub(super) fn session_for(&self, call: &Call) -> Option<Beside> {
        let wanted = call.window.or_else(|| self.in_use());
        let project = call.project.id;
        let anchor = (self.feed.store())
            .read(|db| {
                let first = layout::windows(db)?.first().map(|window| window.id);
                let Some(window) = wanted.or(first) else {
                    return Ok(None);
                };
                let space = (layout::workspaces(db, window)?.into_iter())
                    .find(|space| space.project == project);
                match space {
                    Some(space) => session_in(db, space.id),
                    None => Ok(None),
                }
            })
            .ok()??;
        Some(Beside {
            anchor,
            person: call.person,
        })
    }

    /// The documents of the session terminal `row` is the last of, read as it closes: they
    /// close with it. A session with another terminal or a companion (its chat) keeps them.
    pub(super) fn documents_of(&self, key: &str, row: Row) -> Vec<Row> {
        if !key.starts_with('t') {
            return vec![];
        }
        (self.feed.store())
            .read(|db| {
                let Some(id) = layout::tab_of(db, row)? else {
                    return Ok(vec![]);
                };
                let Some(tab) = layout::tab(db, id)? else {
                    return Ok(vec![]);
                };
                let mut documents = vec![];
                for pane in tab.tree.panes().into_iter().filter(|pane| *pane != row) {
                    let kept = |kind| kind == Kind::Terminal || work_surface::agent(kind);
                    if is(db, pane, kept)? {
                        return Ok(vec![]);
                    }
                    documents.push(pane);
                }
                Ok(documents)
            })
            .unwrap_or_default()
    }

    /// A closed session's `documents` closed after it, off the thread that closed it: each as
    /// its own agent's close would (a file's unsaved text stays its draft, a page its
    /// project's history).
    pub(super) fn close_documents(&self, documents: &[Row]) {
        let keys: Vec<String> = {
            let ledger = crate::lock(&self.ledger);
            (documents.iter())
                .filter_map(|row| ledger.iter().find(|(_, (kept, _))| kept == row))
                .map(|(key, _)| key.clone())
                .collect()
        };
        let Some(desk) = self.me.upgrade().filter(|_| !keys.is_empty()) else {
            return;
        };
        let closing = std::thread::Builder::new()
            .name("desk-session-closed".into())
            .spawn(move || close_each(&desk, &keys));
        if let Err(why) = closing {
            log::warn!("a closed session's documents stay open (no thread: {why})");
        }
    }
}

/// The session of workspace `workspace` that a document asked from no session joins, by its
/// pane in use (else its first in sight): the tab the workspace shows, else its last. None
/// while the project has no tab there.
fn session_in(
    db: &crate::store::Connection,
    workspace: WorkspaceId,
) -> Result<Option<Row>, String> {
    let shown = layout::workspace(db, workspace)?.and_then(|space| space.shown);
    let mut last = None;
    for tab in layout::tabs(db, workspace)? {
        let anchor = tab.focused.or_else(|| tab.tree.visible().first().copied());
        let Some(anchor) = anchor else {
            continue;
        };
        if Some(tab.id) == shown {
            return Ok(Some(anchor));
        }
        last = Some(anchor);
    }
    Ok(last)
}

/// Each of `keys` closed, a refusal logged: the session is gone either way.
fn close_each(desk: &Arc<Desk>, keys: &[String]) {
    for key in keys {
        if let Err(why) = desk.close_tab(key) {
            log::debug!("{key}, a closed session's document, did not close: {why}");
        }
    }
}

#[cfg(test)]
#[path = "sessions_tests.rs"]
mod tests;
