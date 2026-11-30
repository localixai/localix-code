//! One file's comparison as a diff tab draws it: what is staged (HEAD against the index), what
//! changed (the index against the work tree), or the whole file when Git does not track it.
//! Each section holds the whole file as context, so the page folds unchanged runs itself.

use std::path::Path;

use serde_json::{Value, json};

use super::run::Git;
use super::state::{Drawing, Picture};

/// Context enough for any file: the page shows the whole file, folding what did not change.
const WHOLE: &str = "--unified=2147483647";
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
    (picture, drawing): (Picture, Drawing),
) -> Value {
    let name = path.rsplit('/').next().unwrap_or(path);
    let picture = picture(name);
    // A path of a repository inside the project's is compared in that one.
    let (repo, inner) = super::nested::split(root, path);
    let read = sections(&repo, &inner, from);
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
fn sections(root: &Path, path: &str, from: Option<&str>) -> Result<Vec<(Section, String)>, String> {
    if !super::relative(path) {
        return Err("This path is not inside the project.".into());
    }
    let git = Git::find(root).ok_or("Git is not installed.")?;
    let mut found = vec![];
    for section in [Section::Staged, Section::Changes] {
        let patch = section_patch(&git, path, from, section)?;
        if !patch.is_empty() {
            found.push((section, patch));
        }
    }
    if found.is_empty() && untracked(&git, root, path) {
        found.push((
            Section::Untracked,
            section_patch(&git, path, None, Section::Untracked)?,
        ));
    }
    if found.iter().map(|(_, patch)| patch.len()).sum::<usize>() > MOST {
        return Err("This comparison is too large to show here.".into());
    }
    Ok(found)
}

/// Whether `path` is a file Git does not track (and does not ignore), inside the project.
fn untracked(git: &Git, root: &Path, path: &str) -> bool {
    let listed = git.read(&[
        "ls-files",
        "--others",
        "--exclude-standard",
        "-z",
        "--",
        path,
    ]);
    let full = root.join(path);
    let inside = (full.parent().and_then(|above| above.canonicalize().ok()))
        .zip(root.canonicalize().ok())
        .is_some_and(|(above, root)| above.starts_with(root));
    listed.is_ok_and(|ran| ran.ok && !ran.out.is_empty())
        && inside
        && full.symlink_metadata().is_ok_and(|meta| !meta.is_dir())
}

/// One section of `path`'s comparison as Git prints it, the whole file as context; empty when
/// it has nothing.
pub(super) fn section_patch(
    git: &Git,
    path: &str,
    from: Option<&str>,
    section: Section,
) -> Result<String, String> {
    let mut args = vec![
        "diff",
        "--no-ext-diff",
        "--no-textconv",
        "--no-color",
        WHOLE,
    ];
    match section {
        Section::Staged => args.extend(["--relative", "--cached", "-M", "--", path]),
        Section::Changes => args.extend(["--relative", "--", path]),
        // A difference is exit status 1 here.
        Section::Untracked => args.extend(["--no-index", "--", "/dev/null", path]),
    }
    if let (Section::Staged, Some(from)) = (section, from) {
        args.push(from);
    }
    let ran = git
        .read(&args)
        .map_err(|_why| "Git did not finish reading the comparison.".to_string())?;
    match (ran.ok, section) {
        (true, _) => Ok(ran.out),
        (false, Section::Untracked) if ran.out.starts_with("diff --git ") => Ok(ran.out),
        (false, _) => Err("Git could not read the comparison for this file.".into()),
    }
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
