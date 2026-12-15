//! Folders no git call reaches: the daemon's own files when a repository holds
//! its folder. Excluded by pathspec where a command takes paths, and filtered from what git
//! answers everywhere else.

use std::sync::Arc;

use localixd_contracts::access::PathFlavor;

use crate::plan::{Answer, Pathspecs, Plan};

/// The hidden folders and files, by absolute real path, as the caller read them for this call
/// (what is hidden may change between calls), and how this machine writes a path (git prints a
/// path with `/` on every system; Windows' own have `\` and a drive). Cheap to clone: every
/// operation keeps one.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Hide(Arc<[String]>, PathFlavor);

impl Hide {
    /// Nothing hidden.
    #[must_use]
    pub fn nothing() -> Self {
        Self::default()
    }

    /// These absolute paths hidden, each normalized (`.`, `..` and repeated separators
    /// resolved) as `flavor` writes a path.
    #[must_use]
    pub fn new(paths: impl IntoIterator<Item = String>, flavor: PathFlavor) -> Self {
        let hidden = paths.into_iter().map(|path| resolve(flavor, "/", &path));
        Self(hidden.collect(), flavor)
    }

    /// Whether nothing is hidden: then no operation asks git where its repository is.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    /// Whether `path`, relative to `base` (or absolute), is in one of the hidden folders.
    #[must_use]
    pub fn covers(&self, base: &str, path: &str) -> bool {
        let absolute = resolve(self.1, base, path);
        self.0.iter().any(|folder| self.1.within(&absolute, folder))
    }
}

/// What of the hidden folders is in one repository, and its top, to exclude and to filter by.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct InRepository {
    /// The repository's top, as git printed it: already a real path, as git takes its work tree
    /// from the folder's physical path (`tests/repository.rs` holds it to that through a link).
    pub(crate) top: String,
    /// The hidden folders inside it; never empty.
    folders: Vec<String>,
}

/// The run that asks where the repository of `root` is.
pub(crate) fn locate(root: &str) -> Plan {
    Plan::new(root, ["rev-parse", "--show-toplevel"])
}

/// What of `hide` is in the repository `locate` answered; nothing when it is in none.
pub(crate) fn located(hide: &Hide, answer: &Answer) -> Option<InRepository> {
    if !answer.exited(0) {
        return None;
    }
    in_repository(hide, answer.text().trim())
}

/// What of `hide` is in the repository whose top git printed as `top`.
pub(crate) fn in_repository(hide: &Hide, top: &str) -> Option<InRepository> {
    let top = resolve(hide.1, "/", top);
    let folders: Vec<String> = hide
        .0
        .iter()
        .filter(|folder| hide.1.within(folder, &top))
        .cloned()
        .collect();
    (!folders.is_empty()).then_some(InRepository { top, folders })
}

/// The pathspecs for `paths`: as given while nothing hidden is in the repository (every path is
/// literal, [`Pathspecs::Literal`]); else each marked literal by itself and every hidden folder
/// excluded by its absolute path, for a run with pathspec magic on.
pub(crate) fn pathspecs<'p>(
    hidden: Option<&InRepository>,
    paths: impl IntoIterator<Item = &'p str>,
) -> (Vec<String>, Pathspecs) {
    let paths = paths.into_iter();
    let Some(hidden) = hidden else {
        return (paths.map(str::to_owned).collect(), Pathspecs::Literal);
    };
    let mut specs: Vec<String> = paths.map(|path| format!(":(literal){path}")).collect();
    specs.extend(excluding(hidden));
    (specs, Pathspecs::Magic)
}

/// Every hidden folder of the repository as a pathspec that leaves it out.
pub(crate) fn excluding(hidden: &InRepository) -> impl Iterator<Item = String> + '_ {
    hidden
        .folders
        .iter()
        .map(|folder| format!(":(exclude,literal){folder}"))
}

/// `path` resolved against `base` lexically as `flavor` writes a path: `.` and empty segments
/// dropped, `..` taking one off (never above the root), no trailing separator (Node's
/// `path.resolve`). A path that is not absolute even so is kept as it was joined.
pub(crate) fn resolve(flavor: PathFlavor, base: &str, path: &str) -> String {
    let joined = if flavor.is_absolute(path) {
        path.to_owned()
    } else {
        format!("{base}/{path}")
    };
    flavor.normal(&joined).unwrap_or(joined)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paths_resolve_as_their_system_does() {
        let posix = |base, path| resolve(PathFlavor::Posix, base, path);
        assert_eq!(posix("/r", "a/./b//c/"), "/r/a/b/c");
        assert_eq!(posix("/r", "../../.."), "/");
        assert_eq!(posix("/r", "/abs/x/../y"), "/abs/y");
        assert_eq!(posix("/r/", ""), "/r");
        let windows = |base, path| resolve(PathFlavor::Windows, base, path);
        assert_eq!(windows("C:/r", "a/./b//c/"), r"C:\r\a\b\c");
        assert_eq!(windows(r"C:\r", "../../.."), r"C:\");
        assert_eq!(windows("C:/r", "D:/abs/x/../y"), r"D:\abs\y");
    }

    #[test]
    fn a_hidden_folder_covers_its_files_however_they_are_named() {
        let hide = Hide::new(
            [
                "/r/.localixd/daemon.db".to_owned(),
                "/r/.localixd/logs/".to_owned(),
            ],
            PathFlavor::Posix,
        );
        assert!(hide.covers("/r", ".localixd/daemon.db"));
        assert!(hide.covers("/r", ".localixd/../.localixd/logs/daemon.log"));
        assert!(hide.covers("/r/src", "../.localixd/logs"));
        assert!(!hide.covers("/r", ".localixd/harnesses.toml"));
        assert!(!Hide::nothing().covers("/r", "a"));
        // On Windows git prints `/` and the top's case may differ from the folder's.
        let hide = Hide::new([r"C:\Users\Me\r\.localixd".to_owned()], PathFlavor::Windows);
        assert!(hide.covers("C:/users/me/R", ".localixd/daemon.db"));
        assert!(!hide.covers("C:/Users/Me/r", ".localixdx"));
    }
}
