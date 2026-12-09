//! One file's comparison as a diff tab draws it: what is staged (HEAD against the index), what
//! changed (the index against the work tree), or the whole file when Git does not track it.
//! localixd reads each, the whole file as context, so the page folds unchanged runs itself.

use std::path::Path;

use serde_json::{Value, json};

use super::failure;
use super::port::{Daemon, daemon};
use super::state::{Drawing, Picture};

/// The most a comparison may hold in all.
const MOST: usize = 512 * 1024;

/// A section of a file's comparison.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum Section {
    Staged,
    Changes,
    Untracked,
}

impl Section {
    fn id(self) -> &'static str {
        match self {
            Self::Staged => "staged",
            Self::Changes => "changes",
            Self::Untracked => "untracked",
        }
    }
}

/// The model of `path`'s diff tab under the project at `root` (`from`: where a staged rename
/// came from, under the repository holding `path`), as `Diff(model)` takes it: its picture by
/// name, and drawn (`drawing`).
pub(crate) fn model(
    root: &Path,
    path: &str,
    from: Option<&str>,
    drawn: (Picture, Drawing),
) -> Value {
    model_by(&*daemon(), root, path, from, drawn)
}

/// As [`model`], asking `daemon`.
pub(super) fn model_by(
    daemon: &dyn Daemon,
    root: &Path,
    path: &str,
    from: Option<&str>,
    (picture, drawing): (Picture, Drawing),
) -> Value {
    let name = path.rsplit('/').next().unwrap_or(path);
    let picture = picture(name);
    // A path of a repository inside the project's is compared in that one.
    let (repo, inner) = super::nested::split(daemon, root, path);
    let read = sections(daemon, &repo, &inner, from);
    let (sections, error) = match read {
        Ok(sections) => (sections, Value::Null),
        Err(why) => (vec![], json!(why)),
    };
    let (mut added, mut removed) = (0, 0);
    let told: Vec<Value> = (sections.iter())
        .map(|(section, patch)| {
            let (plus, minus) = counted(patch);
            added += plus;
            removed += minus;
            json!({ "id": section.id(), "patch": patch, "binary": binary(patch) })
        })
        .collect();
    json!({
        "path": path,
        "picture": picture,
        "drawing": drawing(picture),
        "added": added,
        "removed": removed,
        "sections": told,
        "error": error,
    })
}

/// Each section of `path` that has something to show, in the order the tab shows them.
fn sections(
    daemon: &dyn Daemon,
    root: &Path,
    path: &str,
    from: Option<&str>,
) -> Result<Vec<(Section, String)>, String> {
    if !super::relative(path) {
        return Err("This path is not inside the project.".into());
    }
    let read = |staged: bool, from: Option<&str>| {
        (daemon.diff(root, path, staged, from))
            .map_err(|refusal| failure::refused("Compare", &refusal).line)
    };
    let (staged, cut_staged) = read(true, from)?;
    let (changed, cut_changed) = read(false, None)?;
    let mut found = vec![];
    if !staged.is_empty() {
        found.push((Section::Staged, staged));
    }
    if !changed.is_empty() {
        // The work tree's comparison of a file git does not track is its whole text, added.
        let section = match found.is_empty() && untracked(&changed) {
            true => Section::Untracked,
            false => Section::Changes,
        };
        found.push((section, changed));
    }
    let size: usize = found.iter().map(|(_, patch)| patch.len()).sum();
    if cut_staged || cut_changed || size > MOST {
        return Err("This comparison is too large to show here.".into());
    }
    Ok(found)
}

/// Whether `patch` is a file's whole text against nothing, as an untracked file is compared.
fn untracked(patch: &str) -> bool {
    (patch.lines().take(4)).any(|line| line.starts_with("new file mode"))
        && patch.lines().any(|line| line == "--- /dev/null")
}

/// The lines a patch adds and removes, its headers not counted.
fn counted(patch: &str) -> (u32, u32) {
    let body = patch
        .find("\n@@")
        .map_or("", |at| patch.get(at..).unwrap_or_default());
    let mut counts = (0, 0);
    for line in body.lines() {
        if line.starts_with('+') {
            counts.0 += 1;
        } else if line.starts_with('-') {
            counts.1 += 1;
        }
    }
    counts
}

fn binary(patch: &str) -> bool {
    (patch.lines()).any(|line| line.starts_with("Binary files ") || line == "GIT binary patch")
}
