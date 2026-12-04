//! A turn's changes the chat showed (its Open diff and Review all): a document tab of the work
//! session, the diff page drawing each file's patch the chat made from the texts before and
//! after (`git_diff::page`), each under its path, with no Git action on it. One file's change
//! names that file, and its Open File opens it. The tab holds what it was opened with and
//! nothing more: opened again after a restart, it says that it is gone.

use std::path::Path;
use std::sync::Arc;

use serde::Deserialize;
use serde_json::{Value, json};

use crate::git::{Drawing, Picture};
use crate::kind::{About, Kind, Said, Tab};

pub(crate) static ABOUT: About = About {
    id: "changes",
    letter: 'd',
    title: "Changes",
    holds: "A turn's changes, from the chat",
    glyph: "M3 4h5M5.5 1.5v5M3 12h5M11 2.5v11",
    fields: &[],
    guide: "A turn's changes the chat showed: Open diff on a file, or Review all.",
    instead: "Open a turn's changes from the chat.",
    closed: "The changes were closed.",
    keys: "",
    document: true,
};

/// The most a comparison may hold in all, as a Git comparison may.
const MOST: usize = 512 * 1024;

/// One file of what the chat asked to show, its path from the project's folder.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub(crate) struct File {
    pub(crate) path: String,
    pub(crate) patch: String,
    pub(crate) added: u64,
    pub(crate) removed: u64,
}

/// What the page posts: a file opened (`{"op":"file","action":"open","path":…}`).
#[derive(Debug, Deserialize)]
struct Posted {
    op: String,
    action: String,
    path: Option<String>,
}

/// The kind: how a file is pictured.
pub(crate) struct Compare {
    pictures: (Picture, Drawing),
}

impl Compare {
    pub(crate) fn new(picture: Picture, drawing: Drawing) -> Self {
        Self {
            pictures: (picture, drawing),
        }
    }

    /// The page's model of `data` (`{title, files}`): one file named in the header, or each
    /// file a section under its path.
    fn model(&self, data: &Value) -> Value {
        let title = data["title"].as_str().unwrap_or(ABOUT.title);
        let files: Vec<File> = serde_json::from_value(data["files"].clone()).unwrap_or_default();
        if files.is_empty() {
            return json!({ "title": ABOUT.title, "error": "These changes are gone: open them again from the chat." });
        }
        if files.iter().map(|file| file.patch.len()).sum::<usize>() > MOST {
            return json!({ "title": title, "error": "These changes are too large to show here." });
        }
        let (added, removed) =
            (files.iter()).fold((0, 0), |(a, r), file| (a + file.added, r + file.removed));
        let sections: Vec<Value> = (files.iter().enumerate())
            .map(|(at, file)| json!({ "id": format!("file-{at}"), "title": file.path, "patch": file.patch }))
            .collect();
        let mut model = json!({ "title": title, "added": added, "removed": removed, "sections": sections, "error": null });
        if let [only] = files.as_slice() {
            let name = only.path.rsplit('/').next().unwrap_or(&only.path);
            let picture = (self.pictures.0)(name);
            model["path"] = json!(only.path);
            model["drawing"] = json!((self.pictures.1)(picture));
            model["picture"] = json!(picture);
            model["sections"][0]["title"] = json!(title);
        }
        model
    }
}

impl Kind for Compare {
    fn about(&self) -> &'static About {
        &ABOUT
    }
    fn page(&self, title: &str) -> String {
        self.page_for(title, &Value::Null)
    }
    fn title_for(&self, data: &Value) -> String {
        let title: String = (data["title"].as_str().unwrap_or(ABOUT.title).chars())
            .filter(|c| !c.is_control())
            .take(96)
            .collect();
        title
    }
    fn page_for(&self, title: &str, data: &Value) -> String {
        crate::git_diff::page(title, &self.model(data))
    }
    /// Drawn from what it was opened with: nothing more is told.
    fn loaded(&self, _tab: &Arc<dyn Tab>) {}
    fn call(&self, _: &Value, _: &Arc<dyn Tab>) -> Result<Said, String> {
        Err(ABOUT.instead.into())
    }
    fn posted(&self, body: &str, tab: &Arc<dyn Tab>) {
        match serde_json::from_str::<Posted>(body) {
            Ok(Posted {
                op,
                action,
                path: Some(path),
            }) if op == "file" && action == "open" => {
                // Only a file of its project, as it really is: no `..` or link leads out.
                let inside =
                    (tab.folder().join(Path::new(&path)).canonicalize().ok()).filter(|file| {
                        tab.folder()
                            .canonicalize()
                            .is_ok_and(|root| file.starts_with(root))
                    });
                if let Some(file) = inside {
                    tab.open_file(&file);
                }
            }
            Ok(_) => {}
            Err(why) => log::warn!("changes: the tab posted what it may not: {why}"),
        }
    }
    fn text(&self) -> String {
        ABOUT.holds.into()
    }
    fn summary(&self) -> String {
        ABOUT.holds.into()
    }
    fn closed(&self, _key: &str) {}
    fn shows_changes(&self) -> bool {
        true
    }
}

#[cfg(test)]
#[path = "compare_tests.rs"]
mod tests;
