//! An app opened from where it does not last (the disk image it came in, or the folder the system
//! keeps a downloaded one apart in) works there and can never be updated: as it opens it offers to
//! move to Applications, and opens again from there. From any other folder a person put it in, the
//! Desktop too, it updates itself as it does from Applications, and nothing is asked.
//!
//! The copy is whole and ours before it is put there ([`place::trusted`]), is put as an update is
//! ([`place::swap`]), and carries no mark of a download: the person has opened it already, and with
//! the mark the system would keep it apart again. An app already in Applications is replaced, or,
//! where it is no older, just opened.

use std::path::{Path, PathBuf};

use tauri::{AppHandle, Wry};

use super::place::{self, Again};
use super::stage::{self, BUNDLE, IDENTIFIER};
use crate::platform::macos::keeper::version::Version;
use crate::platform::macos::windows;

/// Asks over the first window whether to move, where this app is one that should. On their yes it
/// is moved, and this one ends as the one in Applications opens; the app goes on behind the question.
pub(crate) fn offer(app: &AppHandle<Wry>) {
    let here = place::here().filter(|here| place::temporary(here) && place::released(here));
    // Another copy open now has the person's sessions on the screen: it is not replaced under them.
    let Some(here) = here.filter(|_| !localix_macos::apps::others_run(IDENTIFIER)) else {
        return;
    };
    let asked = app.clone();
    said(
        app,
        "Move Localix Code to Applications?",
        "It can’t update itself from where it is now. It opens again from Applications.",
        &["Move to Applications", "Not Now"],
        move |yes| {
            if yes {
                moves(&asked, here.clone());
            }
        },
    );
}

/// The app at `here` moved, off the main thread, and opened there; why not, said.
fn moves(app: &AppHandle<Wry>, here: PathBuf) {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let Err(why) = moved(&here, &folders()).and_then(|again| again.start()) else {
            return app.exit(0);
        };
        let told = app.clone();
        let tell = move || {
            let why = format!("{why}\n\nDrag it to Applications in the Finder.");
            said(&told, "Localix Code was not moved", &why, &["OK"], |_| ());
        };
        if let Err(why) = app.run_on_main_thread(tell) {
            eprintln!("Localix Code: that it was not moved was not said: {why}");
        }
    });
}

/// The system's question over the app's first window.
fn said(
    app: &AppHandle<Wry>,
    title: &str,
    message: &str,
    buttons: &[&str],
    answered: impl Fn(bool) + 'static,
) {
    let window = windows::first(app).and_then(|window| window.ns_window().ok());
    if let Some(window) = window {
        localix_macos::sheet::ask(window.addr(), title, message, buttons, answered);
    }
}

/// The Mac's Applications, then the person's own, where a person who may not write in the first
/// has theirs.
fn folders() -> Vec<PathBuf> {
    let own = std::env::home_dir().map(|home| home.join("Applications"));
    std::iter::once(PathBuf::from("/Applications"))
        .chain(own)
        .collect()
}

/// Where the app goes among `folders`: in the place of the one that is there, else in the first
/// that may be written in, made where it is not there yet.
fn goal(folders: &[PathBuf]) -> Option<PathBuf> {
    let has = |dir: &&PathBuf| dir.join(BUNDLE).is_dir() && place::writable(dir);
    let takes = |dir: &&PathBuf| std::fs::create_dir_all(dir).is_ok() && place::writable(dir);
    let dir = folders.iter().find(has);
    let dir = dir.or_else(|| folders.iter().find(takes))?;
    Some(dir.join(BUNDLE))
}

fn version(app: &Path) -> Option<Version> {
    Version::read(&stage::info(app, "CFBundleShortVersionString").ok()?)
}

/// `app` put in one of `folders`, or the one there taken where it is no older.
fn moved(app: &Path, folders: &[PathBuf]) -> Result<Again, String> {
    let to = goal(folders).ok_or("You may not write in Applications.")?;
    let again = Again {
        old: place::aside(&to),
        place: to.clone(),
    };
    if version(&to) >= version(app) && place::trusted(&to).is_ok() {
        return Ok(again);
    }
    let apart = std::env::temp_dir().join(format!("localix-code-moving-{}", std::process::id()));
    let copy = apart.join(BUNDLE);
    let put = stage::run(
        "/usr/bin/ditto",
        &["--noqtn".as_ref(), app.as_os_str(), copy.as_os_str()],
    )
    .and_then(|()| place::trusted(&copy))
    .and_then(|()| place::swap(&copy, &to));
    let _ = std::fs::remove_dir_all(&apart);
    put.map(|()| again)
}

#[cfg(test)]
#[path = "moving_tests.rs"]
mod tests;
