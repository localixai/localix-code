//! A file's Git comparison in a document tab of the work session: one tab per path in a
//! project (`Kind::shows`), told the comparison again whenever the file or the index changes
//! (the project's one Git worker, `crate::git::Repo`, while the tab is open). What the person
//! does in it (a change block or the whole file staged, unstaged or reverted, the file opened)
//! goes to that worker; a revert or a discard asks first. The page receives comparisons as
//! data and has no access to the checkout.

use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex, Weak};

use serde::Deserialize;
use serde_json::Value;

use crate::git::{
    Act, Block, Checked, Drawing, Hunk, HunkAction, Listening, Picture, Repo, Section,
};
use crate::kind::{About, Kind, Said, Tab};

pub(crate) static ABOUT: About = About {
    id: "git-diff",
    letter: 'g',
    title: "Git Diff",
    holds: "Staged and working tree changes",
    glyph: "M3 4h5M5.5 1.5v5M3 12h5M11 2.5v11",
    fields: &[],
    guide: "Read staged and working tree changes. Pick a changed file in the Git sidebar.",
    instead: "Pick a changed file in the Git sidebar.",
    closed: "The Git comparison was closed.",
    keys: "",
    document: true,
};

/// What the diff page posts.
#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "kebab-case")]
enum Posted {
    Hunk {
        action: HunkAction,
        section: Section,
        block: Block,
    },
    File {
        action: FileAction,
    },
    Refresh,
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "kebab-case")]
enum FileAction {
    Stage,
    Unstage,
    Discard,
    Open,
}

/// An open tab: its project's Git held while it is, and the last model it was told.
struct Shown {
    repo: Repo,
    _listening: Listening,
    told: Arc<Mutex<Option<String>>>,
}

/// The kind: how a file is pictured, and each open tab by its key.
pub(crate) struct Diff {
    pictures: (Picture, Drawing),
    shown: Mutex<HashMap<String, Shown>>,
}

impl Diff {
    pub(crate) fn new(picture: Picture, drawing: Drawing) -> Self {
        Self {
            pictures: (picture, drawing),
            shown: Mutex::default(),
        }
    }

    /// Tab `tab` is told its comparison as its project's Git changes, from now until it closes.
    fn watch(&self, tab: &Arc<dyn Tab>) -> Option<(Repo, Arc<Mutex<Option<String>>>)> {
        let mut shown = crate::lock(&self.shown);
        if let Some(known) = shown.get(tab.key()) {
            return Some((known.repo.clone(), Arc::clone(&known.told)));
        }
        let path = tab.shows()?.to_string();
        // The path's own repository: the project's, or one inside it (`api/`).
        let (root, inner) = crate::git::nested::split(tab.folder(), &path);
        let repo = Repo::open(&root, self.pictures.0);
        let told: Arc<Mutex<Option<String>>> = Arc::default();
        let (painted, weak, pictures) = (Arc::clone(&told), Arc::downgrade(tab), self.pictures);
        let listening = repo.listen(move |snap| {
            let Some(tab) = Weak::upgrade(&weak).filter(|_| snap.state.busy.is_none()) else {
                return;
            };
            let from = (snap.groups.staged.iter())
                .find(|change| change.path == inner)
                .and_then(|change| change.from.as_deref());
            let model = crate::git::model(tab.folder(), &path, from, pictures);
            let model = crate::page::json(&model);
            let mut last = crate::lock(&painted);
            if last.as_deref() != Some(model.as_str()) {
                tab.paint(&format!("window.Diff && window.Diff({model})"));
                *last = Some(model);
            }
        });
        let kept = Shown {
            repo: repo.clone(),
            _listening: listening,
            told: Arc::clone(&told),
        };
        shown.insert(tab.key().to_string(), kept);
        Some((repo, told))
    }

    /// What the person did in tab `tab`'s page.
    fn did(&self, posted: Posted, tab: &Arc<dyn Tab>) {
        let Some((repo, told)) = self.watch(tab) else {
            return;
        };
        let Some(shown) = tab.shows() else {
            return;
        };
        // The path as the repository holding it names it.
        let (_, path) = crate::git::nested::split(tab.folder(), shown);
        // The page is told the comparison again, whatever it was told before.
        let again = {
            let (repo, told) = (repo.clone(), Arc::clone(&told));
            move || {
                *crate::lock(&told) = None;
                repo.refresh();
            }
        };
        let action = match posted {
            Posted::Refresh => return again(),
            Posted::File { action } => action,
            Posted::Hunk {
                action,
                section,
                block,
            } => {
                if action == HunkAction::Revert && !asked(tab, &crate::git::asks::revert()) {
                    return again();
                }
                let from = repo.last().and_then(|snap| {
                    (snap.groups.staged.iter())
                        .find(|change| change.path == path)
                        .and_then(|change| change.from.clone())
                });
                return repo.act(Act::Hunk(Hunk {
                    action,
                    section,
                    path,
                    from,
                    block,
                    stale: Box::new(again),
                }));
            }
        };
        if let FileAction::Open = action {
            return tab.open_file(&repo.root().join(&path));
        }
        let Some(snap) = repo.last() else {
            return again();
        };
        let paths = vec![path];
        let op = match action {
            FileAction::Stage => crate::git::Op::Stage { paths },
            FileAction::Unstage => crate::git::Op::Unstage { paths },
            FileAction::Discard | FileAction::Open => crate::git::Op::Discard { paths },
        };
        let checked = match crate::git::check(op, &snap) {
            Ok(checked) => checked,
            Err(why) => {
                log::warn!("git: the diff tab's {action:?} was refused: {why}");
                return again();
            }
        };
        if let Checked::Discard(changes) = &checked
            && !asked(tab, &crate::git::asks::discard(changes))
        {
            return again();
        }
        let trash_in = Arc::clone(tab);
        repo.act(Act::Op {
            checked,
            trash: Arc::new(move |path: &Path| trash_in.trash(path)),
        });
    }
}

/// Whether the person said yes to `confirm` in the window's dialog.
/// The diff page titled `title`, drawing `model` from the first: a Git comparison's, or a turn's
/// changes the chat showed (`crate::compare`).
pub(crate) fn page(title: &str, model: &Value) -> String {
    let page = crate::page::bundled(
        "git-diff",
        title,
        concat!(
            include_str!("page/diff-lines.css"),
            include_str!("git_diff/page.css")
        ),
        include_str!("git_diff/diff.bundle.js"),
        include_str!("git_diff/diff.sha384"),
    );
    let model = crate::page::escaped(&crate::page::json(model));
    page.replacen(
        "<div id=\"git-diff\"></div>",
        &format!("<div id=\"git-diff\" data-model=\"{model}\"></div>"),
        1,
    )
}

fn asked(tab: &Arc<dyn Tab>, confirm: &crate::git::Confirm) -> bool {
    tab.ask(&crate::kind::Question {
        title: confirm.title.clone(),
        detail: confirm.detail.clone(),
        yes: confirm.yes.clone(),
        danger: confirm.danger,
        asked: true,
        ..crate::kind::Question::default()
    })
    .is_some()
}

impl Kind for Diff {
    fn about(&self) -> &'static About {
        &ABOUT
    }
    fn page(&self, title: &str) -> String {
        self.page_for(title, &Value::Null)
    }
    fn title_for(&self, data: &Value) -> String {
        data["path"]
            .as_str()
            .and_then(|path| Path::new(path).file_name()?.to_str())
            .map_or_else(
                || ABOUT.title.into(),
                |name| {
                    let name: String = name.chars().filter(|c| !c.is_control()).take(96).collect();
                    format!("{name} · Diff")
                },
            )
    }
    fn page_for(&self, title: &str, data: &Value) -> String {
        page(title, data)
    }
    fn loaded(&self, tab: &Arc<dyn Tab>) {
        // The page drew what it was first given: it is told the comparison as it is now.
        if let Some((repo, told)) = self.watch(tab) {
            *crate::lock(&told) = None;
            repo.refresh();
        }
    }
    fn call(&self, _: &Value, _: &Arc<dyn Tab>) -> Result<Said, String> {
        Err(ABOUT.instead.into())
    }
    fn posted(&self, body: &str, tab: &Arc<dyn Tab>) {
        match serde_json::from_str::<Posted>(body) {
            Ok(posted) => self.did(posted, tab),
            Err(why) => log::warn!("git: the diff tab posted what it may not: {why}"),
        }
    }
    fn text(&self) -> String {
        ABOUT.holds.into()
    }
    fn summary(&self) -> String {
        ABOUT.holds.into()
    }
    fn closed(&self, key: &str) {
        crate::lock(&self.shown).remove(key);
    }
    fn compares(&self) -> bool {
        true
    }
    fn shows(&self, data: &Value) -> Option<String> {
        data["path"].as_str().map(String::from)
    }
}

#[cfg(test)]
#[path = "git_diff_tests.rs"]
mod tests;
