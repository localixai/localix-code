//! The daemon's own folder as no call reaches it (S2): the folder by its real path, and each link
//! the daemon follows to it from the name it was given. The daemon reads its files by that name at
//! each call and each start, so who could put another folder in a link's place would write its
//! `access.toml`: a link on the way is kept as the folder is. Read once, as git and the files calls
//! are served.

use std::ffi::OsString;
use std::path::{Component, Path, PathBuf};

use localixd_os::{Native, Places as _};

/// How many links are followed at most, past what any system follows on one path.
const MOST_LINKS: usize = 64;

/// The daemon's own folder and the way to it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Own {
    /// The folder by its real path.
    folder: PathBuf,
    /// Each link on the way to it: the real path of the folder the link is in, with its name.
    links: Vec<PathBuf>,
}

/// Whether `path` is `folder` or in it, compared as this system compares names.
fn within(path: &str, folder: &str) -> bool {
    crate::platform::paths().within(path, folder)
}

/// `path` with its letters in one case. A link's name has no real path to compare by, so another
/// case of it, one entry where the disk ignores case, is kept on every disk.
fn folded(path: &Path) -> String {
    path.to_string_lossy().to_uppercase().to_lowercase()
}

impl Own {
    /// The daemon's folder named `home`, by where it leads now; one not made yet is where it will
    /// be. Blocking: the way to it is read.
    #[must_use]
    pub fn new(home: &Path) -> Self {
        Self {
            folder: localixd_fs::tree::real_or_nearest(home)
                .unwrap_or_else(|_unread| home.to_path_buf()),
            links: links(home),
        }
    }

    /// Every place kept: the folder, then the links that lead to it.
    pub fn places(&self) -> impl Iterator<Item = &Path> {
        std::iter::once(&self.folder)
            .chain(&self.links)
            .map(PathBuf::as_path)
    }

    /// Whether `at` is one of the places or in one: a real path, or the real path of a folder with
    /// the name in it of a link or of what is not there.
    #[must_use]
    pub fn holds(&self, at: &Path) -> bool {
        within(&at.to_string_lossy(), &self.folder.to_string_lossy())
            || (self.links.iter()).any(|link| within(&folded(at), &folded(link)))
    }

    /// Whether one of the places is in the entry `at`, named as for [`Own::holds`], or is it.
    #[must_use]
    pub fn is_in(&self, at: &Path) -> bool {
        within(&self.folder.to_string_lossy(), &at.to_string_lossy())
            || (self.links.iter()).any(|link| within(&folded(link), &folded(at)))
    }
}

/// The links followed on the way to `path`, a link's own way among them, in the order they are.
fn links(path: &Path) -> Vec<PathBuf> {
    let Ok(path) = std::path::absolute(path) else {
        return Vec::new();
    };
    let steps = |path: &Path| -> Vec<OsString> {
        let steps = path.components().rev();
        steps.map(|step| step.as_os_str().to_owned()).collect()
    };
    let mut found = Vec::new();
    let mut at = PathBuf::new();
    let mut left = steps(&path);
    while let Some(step) = left.pop() {
        match Path::new(&step).components().next() {
            Some(Component::ParentDir) => {
                at.pop();
            }
            Some(Component::Normal(name)) => {
                let next = at.join(name);
                match std::fs::read_link(&next) {
                    Ok(leads) if found.len() < MOST_LINKS => {
                        found.push(
                            Native::real(&at)
                                .unwrap_or_else(|_unread| at.clone())
                                .join(name),
                        );
                        left.extend(steps(&leads));
                    }
                    _ => at = next,
                }
            }
            // The root, or a drive on Windows: from there on.
            Some(Component::RootDir | Component::Prefix(_)) => at.push(&step),
            Some(Component::CurDir) | None => {}
        }
    }
    found
}

#[cfg(all(test, unix))]
mod tests;
