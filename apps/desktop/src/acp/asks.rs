//! The page's own asks of the window, a JSON object with an `llx` field: answered here and never
//! sent to localixd. `open`: a file the person followed opened at its line and column, a folder
//! shown in the side's Files view (the desk's, through the tab). `exists`: which of the paths an
//! answer names are on the disk, each a file or a folder. `context`: what a source the person
//! attached holds now (the uncommitted changes, the session's terminal, a commit), as the
//! message goes. `show`: what a source's chip leads to, brought in front. `git`: the branch the
//! branch chip's menu switches to, or a new one, done in the project's Git. `compare`: a turn's
//! changes the page made patches of, shown in a Changes tab. `keep`: the chat the
//! tab shows, kept with it so it opens on it again after a restart. `copy`: text the person
//! copied, put on the system's pasteboard. What reads the disk,
//! Git or a terminal runs on a thread of its own, so it holds back neither the window nor what
//! the chat sends.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde_json::{Map, Value, json};

use super::page;
use crate::kind::{Gathered, Shown, Source, Tab};

/// The most paths one `exists` asks of: more than an answer names, fewer than would keep a
/// disk busy.
const ASKED_MOST: usize = 256;
/// The longest path looked for, in bytes: past it, no path the system takes.
const PATH_MOST: usize = 4096;

/// An ask of the page, as it wrote it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum Ask {
    /// Open `path` (from the project's folder when it is not whole), at `line` and `col`.
    Open {
        path: String,
        line: Option<u32>,
        col: Option<u32>,
    },
    /// Which of `paths` (from `base` when they are not whole) are there; answered by `id`.
    Exists {
        id: Value,
        paths: Vec<String>,
        base: Option<String>,
    },
    /// What `source` holds now (why not, when the window does not know it); answered by `id`.
    Context {
        id: Value,
        source: Result<Source, String>,
    },
    /// What a source's chip leads to, brought in front.
    Show(Shown),
    /// An operation of the project's Git, in the side's words (`{"op":"checkout",...}`): a
    /// switch of branch or a new branch, as the branch chip offers; nothing else.
    Git(String),
    /// A turn's changes the page made patches of (`{title, files}`), shown in a tab.
    Compare(Value),
    /// Text the person copied in the page (a code block, a command), for the system's pasteboard,
    /// which a page loaded as the chat is cannot reach itself.
    Copy(String),
    /// The chat it shows now (`Some`: its session, once it has one a person sent to; `None`: a
    /// new one not sent yet): kept with the tab, the chat it opens on after a restart.
    Keep(Option<String>),
    /// A preference of the page's own by name (`welcome-seen`), kept for every page of the app.
    Flag { key: String, value: bool },
    /// An ask the window does not know: dropped.
    Other(String),
}

/// The ask `body` is, when it is one: a JSON object with an `llx` field.
pub(super) fn read(body: &str) -> Option<Ask> {
    if !body.starts_with('{') || !body.contains("\"llx\"") {
        return None;
    }
    let said: Map<String, Value> = serde_json::from_str(body).ok()?;
    let what = said.get("llx")?;
    let text = |name: &str| said.get(name).and_then(Value::as_str).map(str::to_owned);
    let number =
        |name: &str| (said.get(name).and_then(Value::as_u64)).and_then(|n| u32::try_from(n).ok());
    Some(match what.as_str() {
        Some("open") => match text("path") {
            Some(path) => Ask::Open {
                path,
                line: number("line").filter(|line| *line >= 1),
                col: number("col").filter(|col| *col >= 1),
            },
            None => Ask::Other("open with no path".into()),
        },
        Some("exists") => Ask::Exists {
            id: said.get("id").cloned().unwrap_or(Value::Null),
            paths: (said
                .get("paths")
                .and_then(Value::as_array)
                .into_iter()
                .flatten())
            .filter_map(Value::as_str)
            .take(ASKED_MOST)
            .map(str::to_owned)
            .collect(),
            base: text("base"),
        },
        Some("context") => Ask::Context {
            id: said.get("id").cloned().unwrap_or(Value::Null),
            source: Source::of(said.get("ref")),
        },
        Some("show") => match said
            .get("what")
            .and_then(Value::as_str)
            .and_then(Shown::named)
        {
            Some(what) => Ask::Show(what),
            None => Ask::Other(format!("show {}", said.get("what").unwrap_or(&Value::Null))),
        },
        Some("git") => {
            let op = said.get("op");
            let name = op.and_then(|op| op.get("op")).and_then(Value::as_str);
            match (name, op) {
                (Some("checkout" | "new-branch"), Some(op)) => Ask::Git(op.to_string()),
                _ => Ask::Other(format!("git {}", name.unwrap_or("?"))),
            }
        }
        Some("compare") => match (text("title"), said.get("files")) {
            (Some(title), Some(Value::Array(files))) => {
                Ask::Compare(json!({ "title": title, "files": files }))
            }
            _ => Ask::Other("compare with no title or files".into()),
        },
        Some("copy") => match text("text").filter(|text| !text.is_empty()) {
            Some(text) => Ask::Copy(text),
            None => Ask::Other("copy with no text".into()),
        },
        Some("keep") => match said.get("session") {
            Some(Value::String(session)) if !session.is_empty() => Ask::Keep(Some(session.clone())),
            Some(Value::Null) | None => Ask::Keep(None),
            Some(other) => Ask::Other(format!("keep {other}")),
        },
        Some("flag") => match (text("key"), said.get("value").and_then(Value::as_bool)) {
            (Some(key), Some(value)) => Ask::Flag { key, value },
            _ => Ask::Other("flag with no key or value".into()),
        },
        _ => Ask::Other(what.to_string()),
    })
}

/// `ask` of tab `tab`'s page answered.
pub(super) fn answer(ask: Ask, tab: &Arc<dyn Tab>) {
    match ask {
        Ask::Open { path, line, col } => {
            tab.open_at(&within(tab.folder(), None, &path), line, col);
        }
        Ask::Exists { id, paths, base } => {
            let (tab, folder) = (Arc::downgrade(tab), tab.folder().to_path_buf());
            let looked = std::thread::Builder::new()
                .name("chat-exists".into())
                .spawn(move || {
                    let said = json!({ "id": id, "hits": hits(&paths, &folder, base.as_deref()) });
                    if let Some(tab) = tab.upgrade() {
                        tab.paint(&page::told("exists", &said.to_string()));
                    }
                });
            if let Err(why) = looked {
                log::warn!("chat: which paths are there was not looked for: {why}");
            }
        }
        Ask::Context { id, source } => {
            let tab = Arc::downgrade(tab);
            let gathering = std::thread::Builder::new()
                .name("chat-context".into())
                .spawn(move || {
                    let Some(tab) = tab.upgrade() else {
                        return;
                    };
                    let gathered = source.and_then(|source| tab.gather(&source));
                    tab.paint(&page::told(
                        "context",
                        &gathered_said(&id, gathered).to_string(),
                    ));
                });
            if let Err(why) = gathering {
                log::warn!("chat: a source was not gathered: {why}");
            }
        }
        Ask::Show(what) => tab.show(what),
        Ask::Git(words) => tab.git(&words),
        Ask::Compare(changes) => tab.compare(&changes),
        Ask::Copy(text) => tab.copy(&text),
        Ask::Keep(session) => tab.keep(session.as_deref()),
        Ask::Flag { key, value } => tab.flag(&key, value),
        Ask::Other(what) => log::debug!("chat: the page asked what is not known: {what}"),
    }
}

/// The answer to a `context` ask of `id`: `{id, text, truncated}`, or `{id, error}`.
pub(super) fn gathered_said(id: &Value, gathered: Result<Gathered, String>) -> Value {
    match gathered {
        Ok(Gathered { text, truncated }) => {
            json!({ "id": id, "text": text, "truncated": truncated })
        }
        Err(why) => json!({ "id": id, "error": why }),
    }
}

/// Each of `paths` as asked, with where it really is and whether it is a file or a folder, or
/// null where nothing is.
pub(super) fn hits(paths: &[String], folder: &Path, base: Option<&str>) -> Map<String, Value> {
    (paths.iter())
        .map(|asked| {
            let found = (asked.len() <= PATH_MOST && !asked.is_empty())
                .then(|| within(folder, base, asked))
                .and_then(|path| path.canonicalize().ok())
                .and_then(|path| Some((std::fs::metadata(&path).ok()?, path)));
            let hit = found.map_or(Value::Null, |(meta, path)| {
                let kind = if meta.is_dir() { "folder" } else { "file" };
                json!({ "path": path.display().to_string(), "kind": kind })
            });
            (asked.clone(), hit)
        })
        .collect()
}

/// `asked` as a whole path: as it is when it is one, else from `base` when that is a whole
/// path, else from the project's `folder`.
fn within(folder: &Path, base: Option<&str>, asked: &str) -> PathBuf {
    let base = base.map(Path::new).filter(|base| base.is_absolute());
    base.unwrap_or(folder).join(asked)
}

#[cfg(test)]
#[path = "asks_tests.rs"]
mod tests;
