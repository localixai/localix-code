//! A folder opened as a project (`ReadCall::Project`): its project's root is the nearest folder
//! at or above it, by its real path, that holds `.git` (a repository's folder or a worktree's
//! file), else the folder itself (S2: links followed, as every root of the daemon is).
//!
//! The walk up never reaches the person's home or above it: a home kept as a repository (its
//! settings files under git) would otherwise take in every folder below it as one project. The
//! home itself, opened, is its own project, said so (`RootKind::Home`) so the core never keeps it
//! warm. A folder the daemon made for a client (the browser's chats, `made`), or one inside it,
//! is said so too (`RootKind::Made`): that client's working place, never on the person's list.
//! Blocking: run it off the async threads.

use std::path::{Path, PathBuf};

use localixd_core::{ProjectRead, RootKind};
use localixd_fs::git_dir::{DotGit, dot_git};

/// The folder the daemon makes for the browser's chats under the person's home, by its real path
/// as it is now, so a link to it is told apart too; none while it is not there.
#[must_use]
pub fn made(home: &Path) -> Option<PathBuf> {
    let chats = crate::access::browser_chats_of(&home.to_string_lossy());
    localixd_fs::view::real(Path::new(&chats))
}

/// What `path` is as a project; `home` is the person's home by its real path, none when the
/// system names none; `made` the folder the daemon makes for the browser's chats, by its real
/// path, none while it is not there.
#[must_use]
pub fn project(path: &Path, home: Option<&Path>, made: Option<&Path>) -> ProjectRead {
    let folder = match std::fs::metadata(path) {
        Ok(meta) if meta.is_dir() => {
            localixd_fs::view::real(path).unwrap_or_else(|| path.to_path_buf())
        }
        Ok(_) => return ProjectRead::NotAFolder,
        Err(_) => return ProjectRead::Missing,
    };
    let is_home = |at: &Path| home.is_some_and(|home| home == at);
    let found = folder
        .ancestors()
        .take_while(|at| at == &folder.as_path() || !home.is_some_and(|home| home.starts_with(at)))
        .find(|at| dot_git(at) != DotGit::Absent);
    let root = found.unwrap_or(&folder);
    let kind = if made.is_some_and(|made| root.starts_with(made)) {
        RootKind::Made
    } else if is_home(root) {
        RootKind::Home
    } else {
        RootKind::Folder
    };
    ProjectRead::Root {
        path: root.to_string_lossy().into_owned(),
        repo: found.is_some(),
        kind,
    }
}
