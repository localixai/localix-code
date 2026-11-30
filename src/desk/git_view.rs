//! The side's Git view of a project: its Git held (`crate::git::Repo`, read and watched) while
//! the view is in sight, each snapshot told to the window as `Git(project, state)`, and what
//! the person asks of it checked against the last snapshot, asked first in the window's dialog
//! where it must be (a discard, an undo, a push to the default branch, a new branch's name),
//! then handed to the project's one Git worker. Every operation but `open` is answered with a
//! fresh state, also one refused or declined, so the view never waits for one.

use std::collections::BTreeMap;
use std::sync::Arc;

use crate::browser::Asked;
use crate::git::{Act, Checked, Listening, Op, Repo, Trash};
use crate::projects::{self, ProjectId};

use super::Desk;

/// A project's Git while its view is in sight, and the listener that tells the window.
pub(super) struct Seen {
    repo: Repo,
    _listening: Listening,
}

impl Desk {
    /// What the side's Git view of project `key` said (`refresh`, `hidden`, `do <json>`), done
    /// on a thread of its own: it may read Git or wait for the person's answer.
    pub(super) fn person_on_git(self: &Arc<Self>, key: &str, said: &str) {
        let Some(project) = projects::of_key(key) else {
            return;
        };
        let (desk, key, said) = (Arc::clone(self), key.to_string(), said.to_string());
        let started = std::thread::Builder::new()
            .name("desk-git".into())
            .spawn(move || desk.git_said(project, &key, &said));
        if let Err(why) = started {
            log::warn!("git: what the Git view said had no thread: {why}");
        }
    }

    fn git_said(&self, project: ProjectId, key: &str, said: &str) {
        match said {
            // Out of sight: let go of, its watch ended unless a diff tab of it holds it too.
            "hidden" => drop(crate::lock(&self.gits).remove(&project)),
            // In sight: the view shows one project, so another's it showed is let go of.
            "refresh" => {
                crate::lock(&self.gits).retain(|seen, _| *seen == project);
                match self.git_seen(project, key) {
                    Some(repo) => repo.refresh(),
                    None => {
                        if let Some(browser) = &self.browser {
                            browser.git(key, serde_json::Value::Null);
                        }
                    }
                }
            }
            _ => match said.strip_prefix("do ") {
                Some(words) => self.git_do(project, key, words),
                None => log::warn!("git: the Git view said what is not known: {said}"),
            },
        }
    }

    /// Project `project`'s Git, held while its view is in sight; its snapshots told to the
    /// window from the first.
    fn git_seen(&self, project: ProjectId, key: &str) -> Option<Repo> {
        let mut gits = crate::lock(&self.gits);
        if let Some(seen) = gits.get(&project) {
            return Some(seen.repo.clone());
        }
        let known = self.project_by_id(project)?;
        let repo = Repo::open(&known.path, crate::browser::file_picture);
        let (browser, key) = (self.browser.clone(), key.to_string());
        let listening = repo.listen(move |snap| {
            let state = serde_json::to_value(&snap.state).unwrap_or_default();
            if let Some(browser) = &browser {
                browser.git(&key, state);
            }
        });
        let seen = Seen {
            repo: repo.clone(),
            _listening: listening,
        };
        gits.insert(project, seen);
        Some(repo)
    }

    /// The operation `words` asked of project `project`'s Git: checked, asked, then done.
    fn git_do(&self, project: ProjectId, key: &str, words: &str) {
        let Some(repo) = self.git_seen(project, key) else {
            return;
        };
        let Some(snap) = repo.last() else {
            log::warn!("git: an operation came before the first read; refused");
            return repo.refresh();
        };
        let checked = serde_json::from_str::<Op>(words)
            .map_err(|why| why.to_string())
            .and_then(|op| crate::git::check(op, &snap));
        let mut checked = match checked {
            Ok(checked) => checked,
            Err(why) => {
                log::warn!("git: the Git view's operation was refused: {why}");
                return repo.refresh();
            }
        };
        if let Checked::Open(path) = &checked {
            let path = repo.root().join(path);
            return self.person_on_file(key, path);
        }
        if let Some(confirm) = crate::git::asks::before(&checked, &snap) {
            let Some(given) = self.git_asked(&confirm) else {
                return repo.refresh();
            };
            if let Checked::NameBranch = checked {
                let name = given.get("name").map_or("", String::as_str);
                match Checked::named(name) {
                    Ok(named) => checked = named,
                    Err(why) => {
                        log::warn!("git: {why}");
                        return repo.refresh();
                    }
                }
            }
        }
        let trash: Trash = Arc::new(|path| super::files_ops::trash(path).map_err(|why| why.said()));
        repo.act(Act::Op { checked, trash });
    }

    /// `confirm` asked in the window's dialog: what the person gave when they went on.
    fn git_asked(&self, confirm: &crate::git::Confirm) -> Option<BTreeMap<String, String>> {
        let fields = (confirm.name.iter())
            .map(|hint| crate::kind::Field {
                name: "name".into(),
                label: "Name".into(),
                hint: (*hint).into(),
                secret: false,
                required: true,
            })
            .collect();
        self.browser.as_ref()?.ask(&crate::kind::Question {
            title: confirm.title.clone(),
            detail: confirm.detail.clone(),
            fields,
            yes: confirm.yes.clone(),
            danger: confirm.danger,
            asked: true,
            ..crate::kind::Question::default()
        })
    }

    /// The file at `path` opened as one picked in the Files view.
    fn person_on_file(&self, key: &str, path: std::path::PathBuf) {
        if let Some(desk) = self.me.upgrade() {
            desk.person_asked(key, Asked::File(path));
        }
    }
}
