//! Android only: the page's commands for the servers this phone runs for itself (`crate::local`),
//! and the Kotlin side they need (`LocalServerPlugin`, the foreground service).
//!
//! A person taps once and the app sets a server up in its own storage: an Ubuntu base system run
//! under proot, Node.js, localixd and the agents they chose, this app's device token, then
//! `localixd serve` on a free loopback port that lets the page in, kept alive by a foreground
//! service. The page asks with these commands and hears each change as an event:
//! `local://server` (a server's phase, its install's steps, its versions and what is newer),
//! `local://open` (an address a server's program asked the phone's browser to open) and
//! `local://signin` (an agent's sign-in). The updates' commands are in `crate::update::commands`.
//!
//! Every command is `async`, so none runs on the main thread, where the Kotlin side answers.

use std::sync::Arc;

use serde::Serialize;
use tauri::{AppHandle, Manager as _, Wry};

use crate::local::bridge;
use crate::local::guest::KEYS;
use crate::local::lifecycle;
use crate::local::manager::{Manager, ServerView};
use crate::local::plan::{Agent, agent_key, base_download};
use crate::local::signin::{self, SignIn, SignIns};

type Answer<T> = Result<T, String>;

/// The servers' manager, made at the first command (the Kotlin side is up by then), with the
/// update manifest kept on the phone taken first, so every plan follows its pins.
pub(crate) fn manager(app: &AppHandle<Wry>) -> Answer<Arc<Manager>> {
    if let Some(manager) = app.try_state::<Arc<Manager>>() {
        return Ok(Arc::clone(&manager));
    }
    let paths = app
        .state::<bridge::Bridge<Wry>>()
        .paths()
        .map_err(|error| error.to_string())?;
    crate::update::store::load(&std::path::Path::new(&paths.files).join("u"));
    let made = Arc::new(Manager::new(app.clone(), paths));
    if app.manage(Arc::clone(&made)) {
        lifecycle::watch_stop(Arc::clone(&made));
        return Ok(made);
    }
    Ok(Arc::clone(&app.state::<Arc<Manager>>()))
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
    let quiet = app.clone();
    signin::stop(&quiet, &id);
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

#[tauri::command]
async fn local_signin(app: AppHandle<Wry>, id: String, way: signin::Way) -> Answer<SignIn> {
    blocking(app, move |m| signin::start(&m, &id, &way)).await
}

#[tauri::command]
async fn local_signin_answer(app: AppHandle<Wry>, id: String, text: String) -> Answer<()> {
    signin::answer(&app, &id, &text).map_err(|error| error.to_string())
}

#[tauri::command]
async fn local_signin_current(app: AppHandle<Wry>, id: String) -> Answer<Option<SignIn>> {
    Ok(signin::current(&app, &id))
}

#[tauri::command]
async fn local_signin_stop(app: AppHandle<Wry>, id: String) -> Answer<()> {
    signin::stop(&app, &id);
    Ok(())
}

/// Adds the Kotlin side and the servers' commands to the app.
pub fn attach(builder: tauri::Builder<Wry>) -> tauri::Builder<Wry> {
    builder
        .plugin(bridge::plugin())
        .plugin(crate::update::commands::plugin())
        .manage(Arc::new(SignIns::default()))
        .invoke_handler(tauri::generate_handler![
            local_catalog,
            local_servers,
            local_create,
            local_start,
            local_stop,
            local_repair,
            local_rename,
            local_size,
            local_kept_size,
            local_remove,
            local_add_agents,
            local_endpoint,
            local_keys,
            local_set_key,
            local_signin,
            local_signin_answer,
            local_signin_current,
            local_signin_stop,
            crate::update::commands::update_state,
            crate::update::commands::update_check,
            crate::update::commands::update_app,
            crate::update::commands::update_server,
            crate::update::commands::update_set_auto,
        ])
}
