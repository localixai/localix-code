//! The Git view's repositories: a project folder often holds several (`api/`, `web/`), so the
//! view shows one at a time under a band that names it and lists the others
//! (`crate::git::census`). Which one: the person's pick (the page keeps it per project and says
//! it as the view comes into sight), else the one the terminal of the session they look at is
//! in, else the first with changes. Each state told to the window carries the list and the one
//! shown, so the band and its menu are drawn from what the view was last told.

use std::path::Path;
use std::sync::{Arc, Mutex};

use serde_json::Value;

use crate::browser::Browser;
use crate::git::census::{Census, Summary};
use crate::projects::ProjectId;

use super::Desk;

/// What the band shows of a project's Git: the repository in sight, by its folder under the
/// project, and the last state told, so a new list is told with it.
#[derive(Default)]
pub(super) struct Band {
    pub(super) at: Mutex<String>,
    last: Mutex<Option<Value>>,
}

impl Band {
    /// `state` (a snapshot's, or the last one's again) told to the window with `repos` and the
    /// one in sight; kept as the last.
    pub(super) fn tell(
        &self,
        browser: Option<&Browser>,
        key: &str,
        state: Option<Value>,
        repos: &[Summary],
    ) {
        let mut last = crate::lock(&self.last);
        if let Some(state) = state {
            *last = Some(state);
        }
        let Some(mut told) = last.clone() else {
            return;
        };
        drop(last);
        if let Some(fields) = told.as_object_mut() {
            fields.insert(
                "repos".into(),
                serde_json::to_value(repos).unwrap_or_default(),
            );
            fields.insert("at".into(), Value::String(crate::lock(&self.at).clone()));
        }
        if let Some(browser) = browser {
            browser.git(key, told);
        }
    }
}

/// The census of a project's repositories, telling the window through `band` as it changes.
pub(super) fn census(root: &Path, browser: Option<Browser>, key: &str, band: &Arc<Band>) -> Census {
    let (band, key) = (Arc::clone(band), key.to_string());
    Census::open(root, move |repos| {
        band.tell(browser.as_ref(), &key, None, repos)
    })
}

impl Desk {
    /// The repository of project `project` (at `root`) the view shows among `repos`: `kept`,
    /// else the terminal's, else one with changes (`crate::git::census::chosen`).
    pub(super) fn git_chosen(
        &self,
        (project, root): (ProjectId, &Path),
        repos: &[Summary],
        kept: Option<&str>,
    ) -> String {
        let terminal = self.terminal_under(project, root);
        crate::git::census::chosen(repos, kept, terminal.as_deref()).unwrap_or_default()
    }

    /// The folder, under the project at `root`, of a terminal of the session the person looks
    /// at in `project`: the pane in sight's own when it is one, else the first of its tab's.
    fn terminal_under(&self, project: ProjectId, root: &Path) -> Option<String> {
        let anchor = self.seen_in(project, None)?.anchor;
        let rows = (self.feed.store())
            .read(|db| {
                let Some(tab) = crate::layout::tab_of(db, anchor)? else {
                    return Ok(vec![anchor]);
                };
                let tab = crate::layout::tab(db, tab)?;
                let mut rows = vec![anchor];
                rows.extend(
                    tab.iter()
                        .flat_map(|tab| tab.focused.into_iter().chain(tab.tree.panes())),
                );
                Ok(rows)
            })
            .ok()?;
        let keys: Vec<String> = {
            let ledger = crate::lock(&self.ledger);
            (rows.iter())
                .filter_map(|row| {
                    (ledger.iter())
                        .find(|(key, (at, of))| at == row && *of == project && key.starts_with('t'))
                        .map(|(key, _)| key.clone())
                })
                .collect()
        };
        let root = root.canonicalize().ok()?;
        keys.iter().find_map(|key| {
            let folder = self.session_of(key)?.folder()?.canonicalize().ok()?;
            let under = folder.strip_prefix(&root).ok()?;
            under.to_str().map(String::from)
        })
    }
}
