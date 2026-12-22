//! Android only: the page's commands for the servers this phone runs for itself (`crate::local`),
//! answered by the plugin (`plugin:localix-phone|local_*`), and the Kotlin side they need
//! (`PhonePlugin.kt`, the foreground service).
//!
//! A person taps once and the app sets a server up in its own storage: an Ubuntu base system run
//! under proot, Node.js, localixd and the agents they chose, this app's device token, then
//! `localixd serve` on a free loopback port that lets the page in, kept alive by a foreground
//! service. The page asks with these commands and hears each change as an event:
//! `local://server` (a server's phase, its install's steps, its versions and what is newer) and
//! `local://open` (an address a server's program asked the phone's browser to open). The page's
//! own few secrets (an account's refresh token) are kept here too (`kept_read`, `kept_write`,
//! `crate::kept`). An agent's
//! sign-in program runs in its server by localixd, as on any machine. `local_update` brings what is
//! newer into a server (`crate::update::servers`).
//!
//! Every command is `async`, so none runs on the main thread, where the Kotlin side answers.

use std::sync::{Arc, Mutex, PoisonError};

use serde::Serialize;
use tauri::{AppHandle, Manager as _, Wry};

use crate::local::bridge;
use crate::local::guest::KEYS;
use crate::local::lifecycle;
use crate::local::manager::{Manager, ServerView};
use crate::local::plan::{Agent, agent_key, base_download};
use crate::update::offer::Choice;

type Answer<T> = Result<T, String>;

/// Serializes first-time creation of [`Manager`] so concurrent commands never spawn duplicate
/// watchers.
static MANAGER_INIT: Mutex<()> = Mutex::new(());

/// The servers' manager, made at the first command (the Kotlin side is up by then), with the
/// update manifest kept on the phone taken first, so every plan follows its pins.
pub(crate) fn manager(app: &AppHandle<Wry>) -> Answer<Arc<Manager>> {
    if let Some(manager) = app.try_state::<Arc<Manager>>() {
        return Ok(Arc::clone(&manager));
    }
    let _guard = MANAGER_INIT.lock().unwrap_or_else(PoisonError::into_inner);
    if let Some(manager) = app.try_state::<Arc<Manager>>() {
        return Ok(Arc::clone(&manager));
    }
    let bridge = app
        .try_state::<bridge::Bridge<Wry>>()
        .ok_or_else(|| "the phone plugin is not ready yet".to_owned())?;
    let paths = bridge.paths().map_err(|error| error.to_string())?;
    crate::update::store::load(&std::path::Path::new(&paths.files).join("u"));
    let made = Arc::new(Manager::new(app.clone(), paths));
    if app.manage(Arc::clone(&made)) {
        lifecycle::watch_stop(Arc::clone(&made));
        return Ok(made);
    }
    app.try_state::<Arc<Manager>>()
        .map(|state| Arc::clone(&state))
        .ok_or_else(|| "the servers' manager could not be stored".to_owned())
}

/// Runs `work` off the async threads, since it blocks on files, processes and Kotlin.
async fn blocking<T: Send + 'static>(
    app: AppHandle<Wry>,
    work: impl FnOnce(Arc<Manager>) -> std::io::Result<T> + Send + 'static,
) -> Answer<T> {
    tauri::async_runtime::spawn_blocking(move || {
        let manager = manager(&app)?;
        work(manager).map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

/// An agent a person may choose, as the page offers it.
#[derive(Serialize)]
struct Offered {
    id: &'static str,
    label: &'static str,
    megabytes: u32,
}

/// What a new server downloads before its agents, whether the prepared system is on the phone
/// already (then nothing of it is downloaded: it is copied), and the agents offered.
#[derive(Serialize)]
struct Catalog {
    base: u64,
    ready: bool,
    agents: Vec<Offered>,
    keys: Vec<(&'static str, &'static str)>,
}

#[tauri::command]
async fn local_catalog(app: AppHandle<Wry>) -> Answer<Catalog> {
    let ready = blocking(app, |m| Ok(crate::local::system::ready(&m))).await?;
    Ok(Catalog {
        base: base_download(),
        ready,
        agents: Agent::ALL
            .into_iter()
            .map(|agent| Offered {
                id: agent_key(agent),
                label: agent.label(),
                megabytes: agent.megabytes(),
            })
            .collect(),
        keys: KEYS.to_vec(),
    })
}

#[tauri::command]
async fn local_servers(app: AppHandle<Wry>) -> Answer<Vec<ServerView>> {
    blocking(app, |m| Ok(m.views())).await
}

#[tauri::command]
async fn local_create(app: AppHandle<Wry>, name: String, agents: Vec<Agent>) -> Answer<ServerView> {
    blocking(app, move |m| lifecycle::create(&m, &name, &agents)).await
}

#[tauri::command]
async fn local_start(app: AppHandle<Wry>, id: String) -> Answer<ServerView> {
    blocking(app, move |m| lifecycle::start(&m, &id)).await
}

#[tauri::command]
async fn local_stop(app: AppHandle<Wry>, id: String) -> Answer<()> {
    blocking(app, move |m| {
        lifecycle::stop(&m, &id);
        Ok(())
    })
    .await
}

#[tauri::command]
async fn local_repair(app: AppHandle<Wry>, id: String) -> Answer<ServerView> {
    blocking(app, move |m| lifecycle::repair(&m, &id)).await
}

#[tauri::command]
async fn local_rename(app: AppHandle<Wry>, id: String, name: String) -> Answer<ServerView> {
    blocking(app, move |m| lifecycle::rename(&m, &id, &name)).await
}

#[tauri::command]
async fn local_size(app: AppHandle<Wry>, id: String) -> Answer<u64> {
    blocking(app, move |m| Ok(lifecycle::size(&m, &id))).await
}

/// The bytes kept for every server: the prepared system and the shared npm cache.
#[tauri::command]
async fn local_kept_size(app: AppHandle<Wry>) -> Answer<u64> {
    blocking(app, |m| Ok(lifecycle::kept_size(&m))).await
}

#[tauri::command]
async fn local_remove(app: AppHandle<Wry>, id: String) -> Answer<u64> {
    blocking(app, move |m| lifecycle::remove(&m, &id)).await
}

#[tauri::command]
async fn local_add_agents(
    app: AppHandle<Wry>,
    id: String,
    agents: Vec<Agent>,
) -> Answer<ServerView> {
    blocking(app, move |m| lifecycle::add_agents(&m, &id, &agents)).await
}

/// Where the page connects to a running server.
#[derive(Serialize)]
struct Endpoint {
    port: u16,
    token: String,
}

#[tauri::command]
async fn local_endpoint(app: AppHandle<Wry>, id: String) -> Answer<Endpoint> {
    blocking(app, move |m| {
        lifecycle::endpoint(&m, &id).map(|(port, token)| Endpoint { port, token })
    })
    .await
}

/// Brings `layer` (`all`, `system`, `localixd` or an agent's key) into server `id`, as a person's
/// tap does: a running server is stopped first and started after.
#[tauri::command]
async fn local_update(app: AppHandle<Wry>, id: String, layer: String) -> Answer<ServerView> {
    let choice = Choice::of(&layer).ok_or_else(|| format!("no such layer: {layer}"))?;
    blocking(app, move |m| {
        crate::update::servers::update(&m, &id, choice, true)
    })
    .await
}

#[tauri::command]
async fn local_keys(app: AppHandle<Wry>, id: String) -> Answer<Vec<String>> {
    blocking(app, move |m| Ok(lifecycle::keys(&m, &id))).await
}

#[tauri::command]
async fn local_set_key(
    app: AppHandle<Wry>,
    id: String,
    name: String,
    value: String,
) -> Answer<ServerView> {
    blocking(app, move |m| lifecycle::set_key(&m, &id, &name, &value)).await
}

/// Where the page's kept secrets live: the app's private files (`crate::kept`).
fn kept_path(app: &AppHandle<Wry>) -> Answer<std::path::PathBuf> {
    let paths = app
        .state::<bridge::Bridge<Wry>>()
        .paths()
        .map_err(|error| error.to_string())?;
    Ok(std::path::Path::new(&paths.files).join(crate::kept::FILE))
}

/// The Android Keystore's key, as the kept file seals and opens with it (`KeptSeal.kt`).
struct Keystore(AppHandle<Wry>);

impl crate::kept::Seal for Keystore {
    fn seal(&self, plain: &str) -> std::io::Result<String> {
        let bridge = self.0.state::<bridge::Bridge<Wry>>();
        bridge.seal(plain).map_err(std::io::Error::other)
    }

    fn open(&self, sealed: &str) -> std::io::Result<String> {
        let bridge = self.0.state::<bridge::Bridge<Wry>>();
        bridge.open(sealed).map_err(std::io::Error::other)
    }
}

/// Everything the page keeps with the shell, read once as it starts.
#[tauri::command]
async fn kept_read(app: AppHandle<Wry>) -> Answer<std::collections::BTreeMap<String, String>> {
    let path = kept_path(&app)?;
    let keys = Keystore(app);
    tauri::async_runtime::spawn_blocking(move || crate::kept::read(&path, &keys))
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())
}

/// Keeps `value` under `name` for the page, or forgets the name (no value).
#[tauri::command]
async fn kept_write(app: AppHandle<Wry>, name: String, value: Option<String>) -> Answer<()> {
    let path = kept_path(&app)?;
    let keys = Keystore(app);
    tauri::async_runtime::spawn_blocking(move || {
        crate::kept::write(&path, &name, value.as_deref(), &keys)
    })
    .await
    .map_err(|error| error.to_string())?
    .map_err(|error| error.to_string())
}

/// The servers' commands, for the plugin's handler; each is allowed by its permission
/// (`build.rs`, `permissions/default.toml`).
pub(crate) fn handler() -> impl Fn(tauri::ipc::Invoke<Wry>) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        local_catalog,
        local_servers,
        local_create,
        local_start,
        local_stop,
        local_repair,
        local_update,
        local_rename,
        local_size,
        local_kept_size,
        local_remove,
        local_add_agents,
        local_endpoint,
        local_keys,
        local_set_key,
        kept_read,
        kept_write,
        crate::update::commands::update_state,
        crate::update::commands::update_check,
        crate::update::commands::update_app,
        crate::update::commands::update_set_auto,
        crate::downloads::download_begin,
        crate::downloads::download_write,
        crate::downloads::download_finish,
        crate::downloads::download_abort,
        crate::downloads::download_open,
        crate::downloads::download_share,
        crate::notices::notices,
        crate::notices::working,
        crate::shared::shared,
        crate::recents::recents,
    ]
}
