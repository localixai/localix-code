//! The page's commands for a port of this device's loopback ([`ports`]; the capability `loopback`,
//! Android's and the Mac's): the page listens for a port of another computer (TERM-165) or for the
//! films it plays (TERM-174), hears each connection on its channel, writes the answer, and lets the
//! port go with what asked for it. Each window's ports are its own, and go as it closes ([`forget`]).
//! Bytes cross as base64: Android's web view hands the shell only text.

mod ports;

use std::sync::{Arc, LazyLock};

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use tauri::async_runtime::spawn_blocking;
use tauri::ipc::Channel;

use ports::{Heard, Ports};

static PORTS: LazyLock<Ports> = LazyLock::new(Ports::new);

/// One word of a connection to the page: which, what, and the bytes of `read`.
#[derive(Clone, serde::Serialize)]
pub(crate) struct Told {
    conn: u32,
    kind: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    data: Option<String>,
}

fn told(conn: u32, heard: Heard) -> Told {
    let (kind, data) = match heard {
        Heard::Opened => ("opened", None),
        Heard::Read(bytes) => ("read", Some(STANDARD.encode(bytes))),
        Heard::Ended => ("ended", None),
        Heard::Gone => ("gone", None),
    };
    Told { conn, kind, data }
}

/// Listens for `port` as `key` of the window that asks; the number listened on here.
#[tauri::command]
pub(crate) async fn port_listen(
    window: tauri::WebviewWindow,
    key: String,
    port: u16,
    heard: Channel<Told>,
) -> Result<u16, String> {
    let tell = Arc::new(move |conn, what| {
        // A page that is gone hears nothing: its ports are let go as the next page asks for them.
        drop(heard.send(told(conn, what)));
    });
    spawn_blocking(move || PORTS.listen(window.label(), &key, port, tell))
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())
}

/// Stops listening as `key`, its connections ended.
#[tauri::command]
pub(crate) async fn port_stop(window: tauri::WebviewWindow, key: String) -> Result<(), String> {
    spawn_blocking(move || PORTS.stop(window.label(), &key))
        .await
        .map_err(|error| error.to_string())
}

/// The window `label` closed: its ports go, on a thread of their own (each waits for its last).
pub(crate) fn forget(label: &str) {
    let label = label.to_owned();
    drop(spawn_blocking(move || PORTS.forget(&label)));
}

/// Writes `data` to connection `conn`, answered once it is taken.
#[tauri::command]
pub(crate) async fn port_write(conn: u32, data: String) -> Result<(), String> {
    let bytes = STANDARD.decode(data).map_err(|error| error.to_string())?;
    spawn_blocking(move || PORTS.write(conn, &bytes))
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())
}

/// The computer sends no more on `conn`.
#[tauri::command]
pub(crate) fn port_end(conn: u32) {
    PORTS.end(conn);
}

/// Lets `conn` go at once.
#[tauri::command]
pub(crate) fn port_drop(conn: u32) {
    PORTS.drop_conn(conn);
}

/// The page sent on `bytes` of what `conn` gave.
#[tauri::command]
pub(crate) fn port_took(conn: u32, bytes: usize) {
    PORTS.took(conn, bytes);
}
