//! The keeper as the page reads and asks it: what it tells (`keeper_told`, and the `keeper`
//! event each time that changes), an update (`keeper_update`), an install when there is no copy
//! (`keeper_install`), a restart of the shared daemon (`keeper_restart`, the repair: `localixd
//! stop`, so the next connection starts `serve` anew) and the copy shown in the Finder
//! (`keeper_reveal`). All but the first run on a blocking thread, never the window's. As the app
//! starts, `begin` looks for the copy on a thread of its own: it never installs and never starts
//! anything, then checks for an update only where the copy used is the one the app keeps.

use std::ffi::OsString;
use std::path::Path;
use std::process::Command;
use std::sync::Arc;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, State, Wry};

use super::run::within;
use super::{Keeper, Origin, Told, Updated, warn};
use crate::platform::macos::machine::login_path;

/// How long `localixd stop` and the Finder's `open -R` may take.
const ASKED_MOST: Duration = Duration::from_secs(20);

/// The copy used, as the page reads it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct UsedShown {
    program: String,
    /// The path with the person's home as `~`.
    shown: String,
    version: Option<String>,
    /// Where it is from, in the person's words.
    from: &'static str,
    /// Whether the app keeps it up to date.
    kept: bool,
}

/// What the keeper tells, as the page reads it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ToldShown {
    used: Option<UsedShown>,
    installing: Option<String>,
    failed: Option<String>,
    looking: bool,
}

/// What an update came to, as the page reads it: one key, its value.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum UpdatedShown {
    Installed(String),
    Newest(String),
    Failed(String),
    NotKept(bool),
}

/// `path` as the person reads it: their `home` as `~`.
fn shown(path: &Path, home: Option<&Path>) -> String {
    match home.and_then(|home| path.strip_prefix(home).ok()) {
        Some(under) => format!("~/{}", under.display()),
        None => path.display().to_string(),
    }
}

/// `told` as the page reads it, paths under `home` shown from `~`.
pub(crate) fn told_shown(told: &Told, home: Option<&Path>) -> ToldShown {
    let used = told.used.as_ref().map(|used| UsedShown {
        program: used.program.display().to_string(),
        shown: shown(&used.program, home),
        version: used.version.map(|version| version.to_string()),
        from: used.from.words(),
        kept: used.from == Origin::Kept,
    });
    ToldShown {
        used,
        installing: told.installing.map(|version| version.to_string()),
        failed: told.failed.clone(),
        looking: told.looking,
    }
}

/// `updated` as the page reads it.
pub(crate) fn updated_shown(updated: &Updated) -> UpdatedShown {
    match updated {
        Updated::Installed(version) => UpdatedShown::Installed(version.to_string()),
        Updated::Newest(version) => UpdatedShown::Newest(version.to_string()),
        Updated::Failed(why) => UpdatedShown::Failed(why.clone()),
        Updated::NotKept => UpdatedShown::NotKept(true),
    }
}

impl Keeper {
    /// What the keeper tells now, as the page reads it.
    pub(crate) fn shown(&self) -> ToldShown {
        told_shown(&self.told(), self.home())
    }
}

/// The login shell's `PATH`, as a connection's copy runs with it.
fn path() -> Option<OsString> {
    login_path().map(OsString::from)
}

/// `job` run on a blocking thread, its answer or why it was lost.
async fn blocking<T: Send + 'static>(
    job: impl FnOnce() -> T + Send + 'static,
) -> Result<T, String> {
    let ran = tauri::async_runtime::spawn_blocking(job).await;
    ran.map_err(|why| format!("the keeper's work was lost: {why}"))
}

/// The keeper told to the page with each change, and its first look begun: on a thread of its
/// own, never installing and never starting anything; then an update check where the copy used
/// is the one kept.
pub(crate) fn begin(app: &AppHandle<Wry>, keeper: &Arc<Keeper>) {
    let (app, watched) = (app.clone(), Arc::downgrade(keeper));
    keeper.on_change(Arc::new(move || {
        if let Some(keeper) = watched.upgrade()
            && let Err(why) = app.emit("keeper", keeper.shown())
        {
            warn(&format!("the page was not told: {why}"));
        }
    }));
    keeper.tell(|told| told.looking = true);
    let looking = Arc::clone(keeper);
    let begun = std::thread::Builder::new()
        .name("localixd-look".into())
        .spawn(move || {
            let found = looking.first_look(path().as_deref());
            if found.is_some_and(|found| found.from == Origin::Kept) {
                looking.update();
            }
        });
    if let Err(why) = begun {
        warn(&format!("no first look (no thread: {why})"));
        keeper.tell(|told| told.looking = false);
    }
}

/// What the keeper tells now.
#[tauri::command]
pub(crate) fn keeper_told(keeper: State<'_, Arc<Keeper>>) -> ToldShown {
    keeper.shown()
}

/// The copy the app keeps brought up to date now.
#[tauri::command]
pub(crate) async fn keeper_update(keeper: State<'_, Arc<Keeper>>) -> Result<UpdatedShown, String> {
    let keeper = Arc::clone(&keeper);
    blocking(move || updated_shown(&keeper.update())).await
}

/// The latest release installed now when there is no copy anywhere, else the copy looked for.
#[tauri::command]
pub(crate) async fn keeper_install(keeper: State<'_, Arc<Keeper>>) -> Result<ToldShown, String> {
    let keeper = Arc::clone(&keeper);
    blocking(move || {
        let ready = keeper.ready(path().as_deref());
        ready.map_err(|why| format!("localixd could not be installed: {why}"))?;
        Ok(keeper.shown())
    })
    .await?
}

/// The copy used, or the one a connection would start; why there is none.
fn used(keeper: &Keeper) -> Result<std::path::PathBuf, String> {
    let used = keeper
        .told()
        .used
        .or_else(|| keeper.look(path().as_deref()));
    let used = used.ok_or("there is no localixd on this Mac yet")?;
    Ok(used.program)
}

/// The shared daemon of the copy used stopped (`localixd stop`), so the next connection starts
/// `serve` anew; the connections open now end and the page links again.
#[tauri::command]
pub(crate) async fn keeper_restart(keeper: State<'_, Arc<Keeper>>) -> Result<(), String> {
    let keeper = Arc::clone(&keeper);
    blocking(move || {
        let mut stop = Command::new(used(&keeper)?);
        stop.arg("stop");
        within(stop, ASKED_MOST, &|| {}).map_err(|why| format!("localixd did not stop: {why}"))
    })
    .await?
}

/// The copy used shown in the Finder.
#[tauri::command]
pub(crate) async fn keeper_reveal(keeper: State<'_, Arc<Keeper>>) -> Result<(), String> {
    let keeper = Arc::clone(&keeper);
    blocking(move || {
        let mut open = Command::new("/usr/bin/open");
        open.arg("-R").arg(used(&keeper)?);
        within(open, ASKED_MOST, &|| {}).map_err(|why| format!("not shown in the Finder: {why}"))
    })
    .await?
}

#[cfg(test)]
#[path = "commands_tests.rs"]
mod tests;
