//! [`Tools`] on Unix: git is the one the `PATH` finds, save on macOS, where the system's
//! `/usr/bin/git` is a launcher and the developer folder's own git is run in its place: the
//! folder `DEVELOPER_DIR` names, else the one `xcode-select` chose, else Xcode's, else the
//! command line tools'. A folder with no git leaves the launcher, which then says what is missing.

use std::collections::BTreeMap;
use std::ffi::OsString;
use std::path::{Path, PathBuf};

use super::Unix;
use crate::tools::Tools;

/// The launcher macOS puts on every `PATH`.
const LAUNCHER: &str = "/usr/bin/git";

impl Tools for Unix {
    fn git(env: &BTreeMap<String, String>) -> OsString {
        let found = on_path(env, "git");
        let developer = if cfg!(target_os = "macos") {
            developer_folders(env)
        } else {
            Vec::new()
        };
        behind_launcher(found.as_deref(), &developer, is_file)
            .map_or_else(|| OsString::from("git"), PathBuf::into_os_string)
    }
}

/// The git to run in place of the launcher at `found`: the first of the `developer` folders that
/// holds one. None when `found` is no launcher, so the `PATH`'s git runs as it would.
pub(crate) fn behind_launcher(
    found: Option<&Path>,
    developer: &[PathBuf],
    holds: impl Fn(&Path) -> bool,
) -> Option<PathBuf> {
    if found != Some(Path::new(LAUNCHER)) {
        return None;
    }
    (developer.iter())
        .flat_map(|folder| {
            [
                folder.join("usr/bin/git"),
                folder.join("Contents/Developer/usr/bin/git"),
            ]
        })
        .find(|git| holds(git))
}

/// The developer folders macOS's launcher would look in, in its order.
fn developer_folders(env: &BTreeMap<String, String>) -> Vec<PathBuf> {
    if let Some(named) = env.get("DEVELOPER_DIR").filter(|named| !named.is_empty()) {
        return vec![PathBuf::from(named)];
    }
    if let Ok(chosen) = std::fs::read_link("/var/db/xcode_select_link") {
        return vec![chosen];
    }
    vec![
        PathBuf::from("/Applications/Xcode.app/Contents/Developer"),
        PathBuf::from("/Library/Developer/CommandLineTools"),
    ]
}

/// The first `name` on `env`'s `PATH` that is a file.
fn on_path(env: &BTreeMap<String, String>, name: &str) -> Option<PathBuf> {
    let path = env.get("PATH")?;
    std::env::split_paths(path)
        .map(|folder| folder.join(name))
        .find(|file| is_file(file))
}

/// A file one may run: one that is there and has a run bit.
fn is_file(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt as _;
    std::fs::metadata(path)
        .is_ok_and(|meta| meta.is_file() && meta.permissions().mode() & 0o111 != 0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folders() -> Vec<PathBuf> {
        vec![PathBuf::from("/X/Developer"), PathBuf::from("/CLT")]
    }

    #[test]
    fn a_git_that_is_no_launcher_runs_as_the_path_finds_it() {
        let found = Path::new("/opt/homebrew/bin/git");
        assert_eq!(behind_launcher(Some(found), &folders(), |_| true), None);
        assert_eq!(behind_launcher(None, &folders(), |_| true), None);
    }

    #[test]
    fn the_launcher_gives_way_to_the_first_folder_that_holds_git() {
        let launcher = Some(Path::new(LAUNCHER));
        let only_tools = |git: &Path| git == Path::new("/CLT/usr/bin/git");
        assert_eq!(
            behind_launcher(launcher, &folders(), only_tools),
            Some(PathBuf::from("/CLT/usr/bin/git"))
        );
        assert_eq!(
            behind_launcher(launcher, &folders(), |_| true),
            Some(PathBuf::from("/X/Developer/usr/bin/git"))
        );
    }

    #[test]
    fn an_application_folder_is_looked_into() {
        let launcher = Some(Path::new(LAUNCHER));
        let xcode = [PathBuf::from("/Applications/Xcode.app")];
        let inside = |git: &Path| git.starts_with("/Applications/Xcode.app/Contents/Developer");
        assert_eq!(
            behind_launcher(launcher, &xcode, inside),
            Some(PathBuf::from(
                "/Applications/Xcode.app/Contents/Developer/usr/bin/git"
            ))
        );
    }

    #[test]
    fn no_folder_with_git_leaves_the_launcher() {
        assert_eq!(
            behind_launcher(Some(Path::new(LAUNCHER)), &folders(), |_| false),
            None
        );
    }
}
