//! Where this program lives as an app: inside `Localix Code.app` (macOS, scripts/bundle-macos.sh)
//! it is the app itself, with its name, its icon and its Dock place, and LaunchServices starts
//! it; anywhere else (a build, a package on Linux) it is a plain program, started as one. The
//! layers ask here, never guess from paths of their own.

use std::path::{Path, PathBuf};

/// The app bundle this program is in (`…/Localix Code.app`), its path resolved through links;
/// none for a program outside one.
pub fn app() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let exe = std::fs::canonicalize(&exe).unwrap_or(exe);
    of(&exe).map(Path::to_path_buf)
}

/// Whether this app is where it stays: not run from a mounted disk image or from the place the
/// system moves a downloaded one to (App Translocation), both gone at eject or restart. What is
/// written into the person's tools names this program, so it waits for a bundle that is in
/// place. A program outside a bundle is always in place.
pub fn in_place() -> bool {
    app().is_none_or(|app| !temporary(&app))
}

/// Whether `app` is in a place that does not last.
fn temporary(app: &Path) -> bool {
    app.starts_with("/Volumes")
        || app
            .components()
            .any(|part| part.as_os_str() == "AppTranslocation")
}

/// The bundle `exe` is the program of: `<x>.app/Contents/MacOS/<exe>`.
fn of(exe: &Path) -> Option<&Path> {
    let mut up = exe.ancestors().skip(1);
    let (macos, contents, app) = (up.next()?, up.next()?, up.next()?);
    let named = |dir: &Path, name: &str| dir.file_name().is_some_and(|file| file == name);
    (named(macos, "MacOS")
        && named(contents, "Contents")
        && app.extension().is_some_and(|ext| ext == "app"))
    .then_some(app)
}

#[cfg(test)]
#[path = "bundle_tests.rs"]
mod tests;
