//! The side's Git view of a project: its Git held (`crate::git::Repo`, read and watched) while
//! the view is in sight, the repository shown being the project's or one inside it
//! (`git_repos.rs`), each snapshot told to the window as `Git(project, state)`, and what
//! the person asks of it checked against the last snapshot, asked first in the window's dialog
//! where it must be (a discard, an undo, a push to the default branch, a new branch's name),
//! then handed to the project's one Git worker. Every operation but `open` is answered with a
//! fresh state, also one refused or declined, so the view never waits for one.

use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, Mutex};

use crate::browser::Asked;
use crate::git::census::{Census, changed};
use crate::git::{Act, Checked, Listening, Op, Repo, Trash};
use crate::layout::WindowId;
use crate::projects::{self, ProjectId};

use super::Desk;
use super::git_repos::{self, Band};

/// The Git the desk holds for the window: each Git view in sight, its project's Git held, by
/// project; and the Git each window's status bar follows, its project's own (git_status.rs).
#[derive(Default)]
pub(super) struct Gits {
    pub(super) views: Mutex<HashMap<ProjectId, Seen>>,
    pub(super) statuses: Mutex<HashMap<Option<WindowId>, super::git_status::Followed>>,
}

/// A project's Git while its view is in sight: the repository shown (`repo`, the project's or
/// one inside it), its listener, the census of all of them, and the band they are told through.
pub(super) struct Seen {
    repo: Repo,
    _listening: Listening,
    census: Arc<Census>,
    band: Arc<Band>,
}

impl Desk {
    /// What the side's Git view said (`refresh`, `refresh <json folder>`, `repo <json folder>`,
    /// `hidden`, `do <json>`), done on a thread of its own: it may read Git or wait for the
    /// person's answer.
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
        let (word, rest) = said.split_once(' ').unwrap_or((said, ""));
        let folder = || serde_json::from_str::<String>(rest).ok();
        match word {
            // Out of sight: let go of, its watch ended unless a diff tab of it holds it too.
            "hidden" => drop(crate::lock(&self.gits.views).remove(&project)),
            // In sight (with the repository the person picked, when they did): the view shows
            // one project, so another's it showed is let go of. A repository picked in the band.
            "refresh" | "repo" => {
                crate::lock(&self.gits.views).retain(|seen, _| *seen == project);
                match self.git_seen(project, key, folder().as_deref()) {
                    Some(repo) => repo.refresh(),
                    None => {
                        if let Some(browser) = &self.browser {
                            browser.git(key, serde_json::Value::Null);
                        }
                    }
                }
            }
            "do" => self.git_do(project, key, rest),
            _ => log::warn!("git: the Git view said what is not known: {said}"),
        }
    }

    /// Project `project`'s Git, held while its view is in sight: the repository `wanted` (its
    /// folder under the project) when it is one, else the one chosen for the person; its
    /// snapshots told to the window from the first.
    fn git_seen(&self, project: ProjectId, key: &str, wanted: Option<&str>) -> Option<Repo> {
        let held = crate::lock(&self.gits.views).get(&project).map(|seen| {
            (
                seen.repo.clone(),
                Arc::clone(&seen.census),
                Arc::clone(&seen.band),
            )
        });
        if let Some((repo, _, band)) = &held
            && wanted.is_none_or(|wanted| *crate::lock(&band.at) == wanted)
        {
            return Some(repo.clone());
        }
        let known = self.project_by_id(project)?;
        let (census, band) = held.map_or_else(
            || {
                let band = Arc::new(Band::default());
                let census = git_repos::census(&known.path, self.browser.clone(), key, &band);
                (Arc::new(census), band)
            },
            |(_, census, band)| (census, band),
        );
        let repos = census.repos();
        let at = self.git_chosen((project, &known.path), &repos, wanted);
        let repo = Repo::open(&known.path.join(&at), crate::browser::file_picture);
        crate::lock(&band.at).clone_from(&at);
        let (browser, key) = (self.browser.clone(), key.to_string());
        let (told, counted) = (Arc::clone(&band), Arc::downgrade(&census));
        let listening = repo.listen(move |snap| {
            let state = serde_json::to_value(&snap.state).unwrap_or_default();
            let repos = match counted.upgrade() {
                Some(census) => {
                    let groups = &snap.groups;
                    let changes = changed([&groups.conflicts, &groups.staged, &groups.changes]);
                    census.seen(&at, snap.state.head.branch.clone(), changes);
                    census.repos()
                }
                None => vec![],
            };
            told.tell(browser.as_ref(), &key, Some(state), &repos);
        });
        let seen = Seen {
            repo: repo.clone(),
            _listening: listening,
            census,
            band,
        };
        crate::lock(&self.gits.views).insert(project, seen);
        Some(repo)
    }

    /// The operation `words` asked of project `project`'s Git: checked, asked, then done.
    fn git_do(&self, project: ProjectId, key: &str, words: &str) {
        if let Some(repo) = self.git_seen(project, key, None) {
            self.git_do_in(&repo, key, words);
        }
    }

    /// The operation `words` asked of `repo` from window `key`: checked, asked, then done. It
    /// may wait for the person's answer, so never on the window's thread.
    pub(super) fn git_do_in(&self, repo: &Repo, key: &str, words: &str) {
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
        let trash: Trash =
            Arc::new(|path| super::files_daemon::trash(path).map_err(|why| why.said()));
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
