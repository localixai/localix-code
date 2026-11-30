//! What a session's companion (the chat) is told of its session and its project, from its
//! page's `ready` on and until its tab closes (`crate::kind::Told`): the pictures of files; the
//! file in sight in the session's centre stack, with what the person selected in it, again
//! whenever the layout or that selection changes (the feed's `chat-context` consumer, and the
//! file's tab); the sources it can attach besides files (`chat_sources.rs`), again whenever
//! Git's state, the layout or a terminal's title changes (the project's one Git worker, held
//! while the chat is open, and the same consumer). Nothing is looked at on a timer.
//!
//! It also carries out what the person followed in the chat: a file opened as one picked in
//! the tree is, at its line; a folder shown in the side's Files view, opened down to it.

use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex, Weak};

use serde_json::{Value, json};

use super::Desk;
use crate::browser::Asked;
use crate::feed::{Consumer, Entity, Kind, Notice, Op};
use crate::git::{Listening, Repo};
use crate::kind::Told;
use crate::projects;

/// The chats told of their sessions, by their tab's key.
#[derive(Default)]
pub(super) struct Chats(Mutex<HashMap<String, Followed>>);

/// A chat as it was last told.
struct Followed {
    /// The file in sight as it was last told (null: none); none before the first time.
    editor: Option<Value>,
    /// The sources it can attach as last told; none before the first time.
    sources: Option<Value>,
    /// The project's Git while the chat is open.
    git: (Repo, Listening),
}

impl Desk {
    /// Chat `key`'s page began a link: it is told all it shows of its session now, and from
    /// now on what changes.
    pub(super) fn chat_ready(&self, key: &str) {
        let Some((tab, kind, _)) = self.made_tab(key).filter(|(_, kind, _)| kind.companion())
        else {
            return;
        };
        kind.told(&tab, &Told::Icons(crate::browser::file_table()));
        let editor = self.editor_in_session(key);
        kind.told(&tab, &Told::Editor(&editor));
        let held = (crate::lock(&self.chats.0).get_mut(key)).map(|followed| {
            followed.editor = Some(editor.clone());
            // Told again, as the page is new.
            followed.sources = None;
        });
        if held.is_none() {
            // Its project's Git, read and watched by the project's one worker; each snapshot
            // may change what the chat can attach.
            let repo = Repo::open(tab.folder(), crate::browser::file_picture);
            let (desk, chat) = (Weak::clone(&self.me), key.to_string());
            let listening = repo.listen(move |_| {
                if let Some(desk) = desk.upgrade() {
                    desk.tell_sources(&chat);
                }
            });
            let followed = Followed {
                editor: Some(editor),
                sources: None,
                git: (repo, listening),
            };
            let before = crate::lock(&self.chats.0).insert(key.to_string(), followed);
            drop(before);
        }
        self.tell_sources(key);
    }

    /// Chat `key` told the sources it can attach, where they are not what it was last told:
    /// its project's uncommitted count and newest commits as Git last read them, and its
    /// session's terminal.
    pub(super) fn tell_sources(&self, key: &str) {
        let Some((tab, kind, _)) = self.made_tab(key) else {
            return;
        };
        let Some(repo) = self.chat_repo(key) else {
            return;
        };
        let snap = repo.last();
        let git = snap
            .as_deref()
            .map(|snap| (snap.uncommitted(), &snap.commits[..]));
        let folder = tab.folder().file_name().map(|name| name.to_string_lossy());
        let terminal = self.session_terminal(key).map(|(_, title)| title);
        let pills = snap.as_deref().and_then(super::chat_sources::Pills::of);
        let told = super::chat_sources::sources(
            git,
            pills,
            folder.as_deref().unwrap_or("/"),
            terminal.as_deref(),
        );
        let changed = match crate::lock(&self.chats.0).get_mut(key) {
            Some(followed) if followed.sources.as_ref() != Some(&told) => {
                followed.sources = Some(told.clone());
                true
            }
            Some(_) | None => false,
        };
        if changed {
            kind.told(&tab, &Told::Sources(&told));
        }
    }

    /// The Git chat `key` follows: its project's own, while its page is linked.
    pub(super) fn chat_repo(&self, key: &str) -> Option<Repo> {
        (crate::lock(&self.chats.0).get(key)).map(|followed| followed.git.0.clone())
    }

    /// Every chat told the file in sight in its session, where that is not what it was told.
    pub(super) fn tell_chats(&self) {
        let keys: Vec<String> = crate::lock(&self.chats.0).keys().cloned().collect();
        for key in keys {
            let Some((tab, kind, _)) = self.made_tab(&key) else {
                self.forget_chat(&key);
                continue;
            };
            let editor = self.editor_in_session(&key);
            let changed = match crate::lock(&self.chats.0).get_mut(&key) {
                Some(followed) if followed.editor.as_ref() != Some(&editor) => {
                    followed.editor = Some(editor.clone());
                    true
                }
                Some(_) | None => false,
            };
            if changed {
                kind.told(&tab, &Told::Editor(&editor));
            }
            // Another terminal in the session, or its title changed.
            self.tell_sources(&key);
        }
    }

    /// Chat `key` is told nothing more: its tab closed. Its project's Git is let go of.
    pub(super) fn forget_chat(&self, key: &str) {
        let gone = crate::lock(&self.chats.0).remove(key);
        // Let go of past the lock: the last holder of a project's Git ends its worker.
        drop(gone);
    }

    /// The file in sight in the session chat `key` is the companion of: the document its
    /// centre stack shows, when that is a file's tab, as `{path, name, lines, cols, text}`;
    /// null when it shows another pane or the chat is in no tab.
    pub(super) fn editor_in_session(&self, key: &str) -> Value {
        let Some((row, _)) = crate::lock(&self.ledger).get(key).copied() else {
            return Value::Null;
        };
        let doc = (self.feed.store()).read(|db| {
            let Some(id) = crate::layout::tab_of(db, row)? else {
                return Ok(None);
            };
            Ok(crate::layout::tab(db, id)?.and_then(|tab| tab.tree.doc()))
        });
        let Some(doc) = doc.ok().flatten().filter(|doc| *doc != row) else {
            return Value::Null;
        };
        let file = (crate::lock(&self.ledger).iter())
            .find(|(_, (kept, _))| *kept == doc)
            .map(|(key, _)| key.clone());
        let edits = crate::lock(&self.edits);
        let Some(kept) = file.and_then(|file| edits.get(&file)) else {
            return Value::Null;
        };
        let selected = &kept.selected;
        json!({
            "path": kept.path.display().to_string(),
            "name": kept.name(),
            "lines": selected.lines,
            "cols": selected.cols,
            "text": selected.text,
        })
    }

    /// What the person followed in a chat of the project of group `group`: a file opened as
    /// one picked in the tree is, at `line` and `col` when they are named; a folder shown in
    /// the side's Files view. What is not there opens nothing.
    pub(super) fn person_followed(
        self: &Arc<Self>,
        group: &str,
        path: &Path,
        line: Option<u32>,
        col: Option<u32>,
    ) {
        let path = path.to_path_buf();
        match (std::fs::metadata(&path), line) {
            (Ok(meta), _) if meta.is_dir() => self.tree_reveal(group, &path),
            (Ok(_), Some(line)) => self.person_asked(group, Asked::Spot { path, line, col }),
            (Ok(_), None) => self.person_asked(group, Asked::File(path)),
            (Err(why), _) => log::info!("chat: {} is not opened: {why}", path.display()),
        }
    }

    /// Folder `path` of the project of group `group` shown in the side's Files view: each
    /// folder down to it left open, and it picked, as the tree is next told.
    fn tree_reveal(&self, group: &str, path: &Path) {
        let Some(project) = projects::of_key(group) else {
            return;
        };
        let root = self.project_by_id(project).map(|known| known.path);
        let rel = (root.zip(path.canonicalize().ok()))
            .and_then(|(root, path)| Some(path.strip_prefix(&root).ok()?.to_path_buf()));
        let Some(rel) = rel.and_then(|rel| rel.to_str().map(str::to_owned)) else {
            log::info!("chat: {} is no folder of its project", path.display());
            return;
        };
        if let Some(browser) = &self.browser {
            browser.go(group);
        }
        let opened = self.feed.write(|write| {
            let mut down = String::new();
            for name in rel.split('/').filter(|name| !name.is_empty()) {
                if !down.is_empty() {
                    down.push('/');
                }
                down.push_str(name);
                crate::files::open(write.tx(), project, &down)?;
            }
            write.record(&Entity::Files { project }, Op::Upserted)
        });
        match opened {
            Ok(()) => self.tree_touched(project, &[], (!rel.is_empty()).then_some(rel)),
            Err(why) => log::warn!("chat: a folder is not shown in the tree: {why}"),
        }
    }
}

/// The feed's consumer that keeps each chat told the file in sight in its session and its
/// terminal: any change of the layout may show another, and a terminal's title is kept in the
/// ledger; they are worked out once the notices at hand are read.
pub(super) struct Follower {
    desk: Weak<Desk>,
    owed: bool,
}

/// `desk`'s chats follow the layout from now on.
pub(super) fn follow(desk: &Arc<Desk>) {
    let follower = Follower {
        desk: Arc::downgrade(desk),
        owed: false,
    };
    if let Err(why) = desk.feed.consume(Box::new(follower)) {
        log::warn!("desk: the chats will not follow the file in sight: {why}");
    }
}

impl Consumer for Follower {
    fn name(&self) -> &'static str {
        "chat-context"
    }

    fn kind(&self) -> Kind {
        Kind::Reactor
    }

    fn handle(&mut self, notice: &Notice) -> Result<(), String> {
        match &notice.entity {
            Entity::Window { .. }
            | Entity::Workspace { .. }
            | Entity::Tab { .. }
            | Entity::Pane { .. }
            | Entity::Ledger { .. } => self.owed = true,
            Entity::Said { .. }
            | Entity::Board { .. }
            | Entity::Terminal { .. }
            | Entity::Ask { .. }
            | Entity::Room
            | Entity::Projects
            | Entity::Files { .. } => {}
        }
        Ok(())
    }

    fn caught_up(&mut self) {
        if std::mem::take(&mut self.owed)
            && let Some(desk) = self.desk.upgrade()
        {
            desk.tell_chats();
        }
    }

    fn reconcile(&mut self) {
        if let Some(desk) = self.desk.upgrade() {
            desk.tell_chats();
        }
    }
}

#[cfg(test)]
#[path = "chat_context_tests.rs"]
mod tests;
