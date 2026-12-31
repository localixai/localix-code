//! Files dropped from the Finder, with their real places (TERM-120). The page takes every drop
//! itself (its one mechanism, `packages/ui/src/drag`): the window lets WebKit have the drag, so
//! the tree's own moves and the tabs' drags work as in a browser, and a drop of the computer's
//! files reaches the page's drop as files with no path. The page then asks here where they are
//! (`dropped`): the drag's pasteboard still holds the Finder's file addresses until the next drag,
//! and each is matched to a file the page got by its name. What the page may read after (a file's
//! bytes, a folder's contents) is held to those places alone: the page never names another path.
//! The Finder stays in front as its drag ends in another app, and would have what the person types
//! next; so the window that was dropped on takes the keys (`dropped_here`).

mod walk;

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use localix_macos::card;
use localix_steady::steady;
use objc2_app_kit::NSPasteboard;
use objc2_foundation::{NSString, NSURL};
use serde::Serialize;
use tauri::{Manager as _, State, WebviewWindow};

use super::keeper::held;
use crate::anywhere::CARD;

pub(crate) use walk::Walked;

/// The drag's pasteboard, by the name AppKit gives it.
const DRAG: &str = "Apple CFPasteboard drag";
/// A file's address on a pasteboard item.
const FILE_URL: &str = "public.file-url";
/// The largest file the page is given whole, as its drops write it (25 MB).
pub(super) const MOST: u64 = 25 * 1024 * 1024;

/// One place dropped: its whole path, its name, whether it is a folder, its size in bytes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(crate) struct Place {
    path: String,
    name: String,
    folder: bool,
    size: u64,
}

/// The places of the last drop, the only ones the page may read.
#[derive(Default)]
pub(crate) struct Dropped(Mutex<Vec<PathBuf>>);

/// The path of a `file://` address, its escapes read and a folder's closing `/` dropped; the Finder
/// puts a reference (`file:///.file/id=…`) on the pasteboard, which the system resolves to it.
pub(super) fn path_of(url: &NSString) -> Option<PathBuf> {
    let path = NSURL::URLWithString(url)?.filePathURL()?.path()?;
    Some(PathBuf::from(path.to_string()))
}

/// The paths the drag's pasteboard holds now.
fn on_pasteboard() -> Vec<PathBuf> {
    let board = NSPasteboard::pasteboardWithName(&NSString::from_str(DRAG));
    let kind = NSString::from_str(FILE_URL);
    let items = board.pasteboardItems().map(|items| items.to_vec());
    (items.unwrap_or_default().iter())
        .filter_map(|item| item.stringForType(&kind))
        .filter_map(|url| path_of(&url))
        .collect()
}

/// Of `paths`, those whose name is one of `names` (the files the page's drop got), each once;
/// every one where the page got no file (WebKit hands a page no file for a folder alone).
pub(super) fn matched(paths: Vec<PathBuf>, names: &[String]) -> Vec<PathBuf> {
    let mut kept: Vec<PathBuf> = vec![];
    for path in paths {
        let named = path.file_name().and_then(|name| name.to_str());
        let asked =
            names.is_empty() || named.is_some_and(|name| names.iter().any(|one| one == name));
        if asked && !kept.contains(&path) {
            kept.push(path);
        }
    }
    kept
}

/// What a place is, read from the disk; none where it is gone.
fn place(path: &Path) -> Option<Place> {
    let meta = std::fs::metadata(path).ok()?;
    Some(Place {
        path: path.display().to_string(),
        name: path.file_name()?.to_string_lossy().into_owned(),
        folder: meta.is_dir(),
        size: if meta.is_dir() { 0 } else { meta.len() },
    })
}

/// The real places of the files the page's last drop got, by their `names`.
#[tauri::command]
pub(crate) fn dropped(dropped: State<'_, Dropped>, names: Vec<String>) -> Vec<Place> {
    let paths = matched(on_pasteboard(), &names);
    let places = paths.iter().filter_map(|path| place(path)).collect();
    *held(&dropped.0) = paths;
    places
}

/// Something was let go over `window` while another app had the keys: they are this window's now. The card over another app
/// takes them as by a press, and leaves that app in front.
#[tauri::command]
pub(crate) fn dropped_here(window: WebviewWindow) {
    let done = match window.label() {
        CARD => (window.app_handle()).run_on_main_thread(|| {
            steady(card::takes_keys);
        }),
        _ => window.set_focus(),
    };
    if let Err(why) = done {
        eprintln!("Localix Code: the window dropped on has no keys: {why}");
    }
}

/// Whether `path` is one of the last drop's places or lies inside one.
pub(super) fn allowed(roots: &[PathBuf], path: &Path) -> bool {
    let clean = !path.components().any(|part| part.as_os_str() == "..");
    clean && roots.iter().any(|root| path.starts_with(root))
}

fn checked(dropped: &State<'_, Dropped>, path: &str) -> Result<PathBuf, String> {
    let path = PathBuf::from(path);
    let roots = held(&dropped.0);
    if !allowed(&roots, &path) {
        return Err(format!("{} was not dropped here", path.display()));
    }
    let meta =
        std::fs::symlink_metadata(&path).map_err(|why| format!("{}: {why}", path.display()))?;
    if meta.file_type().is_symlink() {
        return Err(format!("{} is a symbolic link", path.display()));
    }
    let canon = std::fs::canonicalize(&path).map_err(|why| format!("{}: {why}", path.display()))?;
    let within = roots
        .iter()
        .filter_map(|root| std::fs::canonicalize(root).ok())
        .any(|root| canon.starts_with(&root));
    match within {
        true => Ok(canon),
        false => Err(format!("{} was not dropped here", path.display())),
    }
}

/// A dropped file's bytes, as base64, when it is no larger than the drops take.
#[tauri::command]
pub(crate) async fn dropped_read(
    dropped: State<'_, Dropped>,
    path: String,
) -> Result<String, String> {
    let path = checked(&dropped, &path)?;
    let read = tauri::async_runtime::spawn_blocking(move || walk::read(&path, MOST)).await;
    read.map_err(|why| why.to_string())?
}

/// What a dropped folder holds, every folder and file under it, each path from the folder.
#[tauri::command]
pub(crate) async fn dropped_walk(
    dropped: State<'_, Dropped>,
    path: String,
) -> Result<Vec<Walked>, String> {
    let path = checked(&dropped, &path)?;
    let walked = tauri::async_runtime::spawn_blocking(move || walk::walk(&path)).await;
    walked.map_err(|why| why.to_string())?
}

#[cfg(test)]
#[path = "drop_tests.rs"]
mod tests;
