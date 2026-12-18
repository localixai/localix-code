//! This Mac as one of the page's machines (`this-machine`, TERM-120): the page speaks to this
//! Mac's localixd the way the desktop app does, through the shared `serve`'s Unix socket as the
//! `local` device, with the shell carrying the bytes. No token, no TCP port, nothing kept in the
//! page. One JSON-RPC message is one call one way (`machine_send`) and one message on the page's
//! channel the other (`{"text"}`, and `{"end"}` with why once the connection is gone). A `serve`
//! not running is started by the copy the keeper chooses, installed first when there is none
//! (`find.rs`); each connection is a moment to look for a newer release, at most hourly. The app
//! does the same once as it opens (`begin`), whoever is signed in and before any window asks: the
//! engine is the app's own to set up, never the account's (owner, 2026-12-17).

mod find;
mod ws;

use std::collections::HashMap;
use std::os::unix::net::UnixStream;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex, PoisonError};

use serde_json::{Value, json};
use tauri::State;
use tauri::ipc::Channel;

use find::Unreached;
pub(crate) use find::login_path;
use ws::{Heard, Writer};

use super::keeper::Keeper;

type SharedWriter = Arc<Mutex<Writer>>;
type OpenLines = Arc<Mutex<HashMap<u32, SharedWriter>>>;

/// The connections open, by the number the page knows each by.
#[derive(Default)]
pub(crate) struct Lines {
    open: OpenLines,
    next: AtomicU32,
}

/// Where on the socket a connection goes: this Mac's own ACP, or another machine of the
/// account through it (localixd `docs/link.md`: `/acp?machine=<device>`, end to end encrypted
/// to the key the account's trust log holds). A device id is 32 lower-case hex characters;
/// anything else is refused before it reaches the request line.
fn target(machine: Option<&str>) -> Result<String, String> {
    match machine {
        None => Ok("/acp".to_owned()),
        Some(device)
            if device.len() == 32
                && device
                    .bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)) =>
        {
            Ok(format!("/acp?machine={device}"))
        }
        Some(_) => Err("not a machine of the account".to_owned()),
    }
}

/// This Mac's `serve` made to run as the app opens, on a thread of its own: its copy installed
/// when there is none, with nobody signed in and no window asking yet. A start that does not go
/// is said by the first connection, which tries it again (`connected`).
pub(crate) fn begin(keeper: &Arc<Keeper>) {
    let keeper = Arc::clone(keeper);
    let begun = std::thread::Builder::new()
        .name("localixd-start".into())
        .spawn(move || {
            let listens = find::socket().is_some_and(|socket| UnixStream::connect(socket).is_ok());
            if let Err(why) = running(listens, || find::start(&keeper)) {
                eprintln!("localixd: {}", why.said());
            }
        });
    if let Err(why) = begun {
        eprintln!("localixd: not started as the app opened (no thread: {why})");
    }
}

/// `serve` running: left alone where it `listens` already, else started.
fn running(listens: bool, start: impl FnOnce() -> Result<(), Unreached>) -> Result<(), Unreached> {
    if listens { Ok(()) } else { start() }
}

/// The socket's WebSocket at `target`, with `serve` started first when none answers.
fn connected(keeper: &Keeper, target: &str) -> Result<(ws::Reader, Writer), Unreached> {
    let socket = find::socket().ok_or(Unreached::NoHome)?;
    if let Ok(pair) = ws::connect(&socket, target) {
        return Ok(pair);
    }
    find::start(keeper)?;
    ws::connect(&socket, target).map_err(|why| Unreached::Socket(why.to_string()))
}

/// Hands each message the daemon sends to `page`, answers its pings, removes `id` from `open`
/// when the socket closes so dead descriptors are never leaked, and says the end.
fn read(
    reader: ws::Reader,
    writer: &SharedWriter,
    open: &OpenLines,
    id: u32,
    page: &Channel<Value>,
) {
    read_loop(reader, writer, open, id, |value| page.send(value).is_ok());
}

fn read_loop(
    mut reader: ws::Reader,
    writer: &SharedWriter,
    open: &OpenLines,
    id: u32,
    mut deliver: impl FnMut(Value) -> bool,
) {
    loop {
        match reader.next() {
            Heard::Text(text) => {
                if !deliver(json!({ "text": text })) {
                    break;
                }
            }
            Heard::Ping(payload) => {
                let mut writer = writer.lock().unwrap_or_else(PoisonError::into_inner);
                if writer.pong(&payload).is_err() {
                    break;
                }
            }
            Heard::Closed => break,
        }
    }
    open.lock()
        .unwrap_or_else(PoisonError::into_inner)
        .remove(&id);
    let _ = deliver(json!({ "end": "localixd closed the connection" }));
}

/// Opens a connection to this Mac's localixd, or through it to `machine`, another machine of the
/// account, its messages sent on `page`: its number.
#[tauri::command]
pub(crate) async fn machine_open(
    lines: State<'_, Lines>,
    keeper: State<'_, Arc<Keeper>>,
    page: Channel<Value>,
    machine: Option<String>,
) -> Result<u32, String> {
    let target = target(machine.as_deref())?;
    let keeper = Arc::clone(&keeper);
    let connecting = Arc::clone(&keeper);
    let opened =
        tauri::async_runtime::spawn_blocking(move || connected(&connecting, &target)).await;
    let (reader, writer) = opened
        .map_err(|why| why.to_string())?
        .map_err(|why| why.said())?;
    // A connection is a moment to bring the kept copy up to date; the next `serve` starts it.
    keeper.update_soon();
    let writer = Arc::new(Mutex::new(writer));
    let id = lines.next.fetch_add(1, Ordering::Relaxed);
    let open = Arc::clone(&lines.open);
    open.lock()
        .unwrap_or_else(PoisonError::into_inner)
        .insert(id, Arc::clone(&writer));
    if let Err(why) = std::thread::Builder::new()
        .name(format!("this-machine-{id}"))
        .spawn(move || read(reader, &writer, &open, id, &page))
    {
        lines
            .open
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .remove(&id);
        return Err(why.to_string());
    }
    Ok(id)
}

/// Sends one message's text on connection `id`.
#[tauri::command]
pub(crate) fn machine_send(lines: State<'_, Lines>, id: u32, text: String) -> Result<(), String> {
    let writer = lines
        .open
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .get(&id)
        .cloned();
    let writer = writer.ok_or("the connection to localixd is closed")?;
    let mut writer = writer.lock().unwrap_or_else(PoisonError::into_inner);
    writer.text(&text).map_err(|why| why.to_string())
}

/// Ends connection `id`.
#[tauri::command]
pub(crate) fn machine_close(lines: State<'_, Lines>, id: u32) {
    let writer = lines
        .open
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .remove(&id);
    if let Some(writer) = writer {
        writer
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .close();
    }
}

/// This Mac's home folder, where its projects are looked for first.
#[tauri::command]
pub(crate) fn machine_home() -> Option<String> {
    std::env::var("HOME").ok()
}

#[cfg(test)]
mod tests {
    use std::cell::Cell;
    use std::collections::HashMap;
    use std::os::unix::net::UnixStream;
    use std::sync::{Arc, Mutex};

    use super::{OpenLines, Unreached, read_loop, running, target, ws};

    #[test]
    fn a_serve_that_listens_is_left_alone_and_one_that_does_not_is_started() {
        let started = Cell::new(0);
        let start = || {
            started.set(started.get() + 1);
            Ok(())
        };
        assert!(running(true, start).is_ok());
        assert_eq!(started.get(), 0, "a running serve is not started again");
        assert!(running(false, start).is_ok());
        assert_eq!(started.get(), 1);
    }

    #[test]
    fn a_start_that_does_not_go_says_why() {
        let failed = running(false, || Err(Unreached::NotStarted("no".into())));
        assert_eq!(
            failed.map_err(|why| why.said()),
            Err("localixd did not start: no".to_owned())
        );
    }

    #[test]
    fn this_mac_is_its_own_acp_and_another_machine_is_named_by_its_device() {
        assert_eq!(target(None).as_deref(), Ok("/acp"));
        let device = "34750f98bd59fcfc946da45aaabe933b";
        assert_eq!(target(Some(device)), Ok(format!("/acp?machine={device}")));
    }

    #[test]
    fn anything_but_a_device_id_is_refused_before_the_request_line() {
        for wrong in [
            "",
            "34750F98BD59FCFC946DA45AAABE933B",
            "34750f98bd59fcfc946da45aaabe933",
            "34750f98bd59fcfc946da45aaabe933b\r\nHost: x",
            "../../etc",
        ] {
            assert!(target(Some(wrong)).is_err(), "{wrong:?}");
        }
    }

    #[test]
    fn a_closed_socket_is_removed_from_open_lines() -> std::io::Result<()> {
        let (client, server) = UnixStream::pair()?;
        let (reader, writer) = ws::over_stream(client)?;
        let writer = Arc::new(Mutex::new(writer));
        let open: OpenLines = Arc::new(Mutex::new(HashMap::from([(7, Arc::clone(&writer))])));
        drop(server);

        let mut sent = Vec::new();
        read_loop(reader, &writer, &open, 7, |value| {
            sent.push(value);
            true
        });

        assert!(
            open.lock()
                .unwrap_or_else(super::PoisonError::into_inner)
                .is_empty()
        );
        assert_eq!(sent.len(), 1);
        assert!(sent[0].get("end").is_some());
        Ok(())
    }
}
