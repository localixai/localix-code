//! This Mac as one of the page's machines (`this-machine`, TERM-120): the page speaks to this
//! Mac's localixd the way the desktop app does, through the shared `serve`'s Unix socket as the
//! `local` device, with the shell carrying the bytes. No token, no TCP port, nothing kept in the
//! page. One JSON-RPC message is one call one way (`machine_send`) and one message on the page's
//! channel the other (`{"text"}`, and `{"end"}` with why once the connection is gone). A connection
//! has two threads: one reads, one writes what is queued for it, so messages go in the order the
//! page sent them and a daemon that stops reading holds up neither the window nor a close. A `serve`
//! not running is started by the copy the keeper chooses, installed first when there is none
//! (`find.rs`); each connection is a moment to look for a newer release, at most hourly. The app
//! does the same once as it opens (`begin`), whoever is signed in and before any window asks: the
//! engine is the app's own to set up, never the account's (owner, 2026-12-17).

mod find;
mod ws;

use std::collections::HashMap;
use std::net::Shutdown;
use std::os::unix::net::UnixStream;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex, OnceLock, TryLockError};

use serde_json::{Value, json};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State, WebviewWindow};

use find::Unreached;
pub(crate) use find::login_path;
use ws::{ConnectError, Heard, Writer};

use super::keeper::{Keeper, held};

/// What is said to the daemon on a connection, in the order it is queued.
enum Say {
    Text(String),
    Pong(Vec<u8>),
}

/// A connection's socket, as its two threads and a close share it.
struct Wire {
    /// The write half, held through a write: by the writing thread, and by a close of a free one.
    writer: Mutex<Writer>,
    /// The same socket, shut without waiting for the write half.
    raw: UnixStream,
    /// Why a write failed: the words the page's end carries then.
    failed: OnceLock<String>,
}

struct OpenLine {
    owner: String,
    say: Sender<Say>,
    wire: Arc<Wire>,
}
type OpenLines = Arc<Mutex<HashMap<u32, OpenLine>>>;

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

/// This Mac's `serve` made to run as the app opens, where none listens yet, on a thread of its own:
/// its copy installed when there is none, with nobody signed in and no window asking yet. A start
/// that does not go is said by the first connection, which tries it again (`connected`).
pub(crate) fn begin(keeper: &Arc<Keeper>) {
    let keeper = Arc::clone(keeper);
    let begun = std::thread::Builder::new()
        .name("localixd-start".into())
        .spawn(move || {
            if let Err(why) = find::start(&keeper) {
                eprintln!("localixd: {}", why.said());
            }
        });
    if let Err(why) = begun {
        eprintln!("localixd: not started as the app opened (no thread: {why})");
    }
}

/// The socket's WebSocket at `target`, with `serve` started first only when no daemon listens.
fn connected(keeper: &Keeper, target: &str) -> Result<(ws::Reader, Writer, UnixStream), Unreached> {
    let socket = find::socket().ok_or(Unreached::NoHome)?;
    match ws::connect(&socket, target) {
        Ok(triple) => return Ok(triple),
        Err(ConnectError::Upgrade(why)) => return Err(Unreached::Socket(why.to_string())),
        Err(ConnectError::Unreachable(_)) => {}
    }
    find::start(keeper)?;
    ws::connect(&socket, target).map_err(|why| match why {
        ConnectError::Unreachable(err) | ConnectError::Upgrade(err) => {
            Unreached::Socket(err.to_string())
        }
    })
}

impl Wire {
    fn new(writer: Writer, raw: UnixStream) -> Arc<Self> {
        Arc::new(Self {
            writer: Mutex::new(writer),
            raw,
            failed: OnceLock::new(),
        })
    }

    /// Writes what is queued, one after another, until nobody can queue more or a write fails.
    /// A failed write shuts the socket, and its reader says the end with the failure's words.
    fn write(&self, queue: &Receiver<Say>) {
        for say in queue {
            let mut writer = held(&self.writer);
            let written = match say {
                Say::Text(text) => writer.text(&text).map_err(|why| why.to_string()),
                Say::Pong(payload) => writer
                    .pong(&payload)
                    .map_err(|_| "localixd closed the connection".to_owned()),
            };
            if let Err(words) = written {
                let _ = self.failed.set(words);
                self.shut();
                return;
            }
        }
    }

    /// Ends the connection at once, a write under way with it.
    fn shut(&self) {
        let _ = self.raw.shutdown(Shutdown::Both);
    }

    /// Ends the connection with a normal closure, or at once when a write is under way: it may
    /// be stalled.
    fn close(&self) {
        match self.writer.try_lock() {
            Ok(mut writer) => writer.close(),
            Err(TryLockError::Poisoned(_) | TryLockError::WouldBlock) => self.shut(),
        }
    }
}

/// Closes and removes every daemon connection owned by window `label`.
pub(super) fn forget(app: &AppHandle, label: &str) {
    let lines = app.state::<Lines>();
    let dropped: Vec<OpenLine> = held(&lines.open)
        .extract_if(|_, line| line.owner == label)
        .map(|(_, line)| line)
        .collect();
    for line in dropped {
        line.wire.shut();
    }
}

/// Hands each message the daemon sends to `deliver`, queues an answer to its pings, and once the
/// socket is gone says the end, one for the reading and the writing alike, then removes `id` from
/// `open` so dead descriptors are never leaked. The end comes first: a message sent in between is
/// queued to nobody, not refused with words of its own.
fn read(
    mut reader: ws::Reader,
    (say, wire): (&Sender<Say>, &Wire),
    open: &OpenLines,
    id: u32,
    mut deliver: impl FnMut(Value) -> bool,
) {
    let (clean, words) = loop {
        match reader.next() {
            Heard::Text(text) => {
                if !deliver(json!({ "text": text })) {
                    break (true, "the page channel closed".to_owned());
                }
            }
            // Nobody writes any more once a write failed: the socket is shut, and its end is next.
            Heard::Ping(payload) => drop(say.send(Say::Pong(payload))),
            Heard::Closed { clean, words } => break (clean, words),
        }
    };
    let (clean, words) = match wire.failed.get() {
        Some(failed) => (false, failed.clone()),
        None => (clean, words),
    };
    let _ = deliver(json!({ "end": { "clean": clean, "words": words } }));
    held(open).remove(&id);
}

/// Queues `text` on connection `id`. Its failure to be written is the connection's end, said once
/// by the reader; only a connection not open is refused here.
fn send(open: &OpenLines, id: u32, text: String) -> Result<(), String> {
    let open = held(open);
    let line = open
        .get(&id)
        .ok_or("the connection to localixd is closed")?;
    let _ = line.say.send(Say::Text(text));
    Ok(())
}

/// Keeps the connection `reader` and `wire` are of as `owner`'s number `id`, with a thread that
/// writes and one that reads, each message handed to `deliver`.
fn hold(
    open: &OpenLines,
    (id, owner): (u32, String),
    (reader, wire): (ws::Reader, Arc<Wire>),
    deliver: impl FnMut(Value) -> bool + Send + 'static,
) -> std::io::Result<()> {
    let (say, queue) = mpsc::channel();
    held(open).insert(
        id,
        OpenLine {
            owner,
            say: say.clone(),
            wire: Arc::clone(&wire),
        },
    );
    let writing = Arc::clone(&wire);
    let lines = Arc::clone(open);
    let named = |what: &str| std::thread::Builder::new().name(format!("this-machine-{id}-{what}"));
    let begun = named("out")
        .spawn(move || writing.write(&queue))
        .and_then(|_| named("in").spawn(move || read(reader, (&say, &wire), &lines, id, deliver)));
    if begun.is_err()
        && let Some(line) = held(open).remove(&id)
    {
        line.wire.shut();
    }
    begun.map(drop)
}

/// Opens a connection to this Mac's localixd, or through it to `machine`, another machine of the
/// account, its messages sent on `page`: its number.
#[tauri::command]
pub(crate) async fn machine_open(
    window: WebviewWindow,
    lines: State<'_, Lines>,
    keeper: State<'_, Arc<Keeper>>,
    page: Channel<Value>,
    machine: Option<String>,
) -> Result<u32, String> {
    let target = target(machine.as_deref())?;
    let owner = window.label().to_owned();
    let app = window.app_handle().clone();
    let keeper = Arc::clone(&keeper);
    let connecting = Arc::clone(&keeper);
    let opened =
        tauri::async_runtime::spawn_blocking(move || connected(&connecting, &target)).await;
    let (reader, writer, raw) = opened
        .map_err(|why| why.to_string())?
        .map_err(|why| why.said())?;
    if app.get_webview_window(&owner).is_none() {
        let _ = raw.shutdown(Shutdown::Both);
        return Err("window closed".to_owned());
    }
    // A connection is a moment to bring the kept copy up to date; the next `serve` starts it.
    keeper.update_soon();
    let id = lines.next.fetch_add(1, Ordering::Relaxed);
    let deliver = move |value| page.send(value).is_ok();
    let line = (reader, Wire::new(writer, raw));
    hold(&lines.open, (id, owner), line, deliver).map_err(|why| why.to_string())?;
    Ok(id)
}

/// Sends one message's text on connection `id`. A plain command, run on the window's thread as it
/// comes, so two messages keep their order; it only queues, so a stalled write never holds the
/// window up.
#[tauri::command]
pub(crate) fn machine_send(lines: State<'_, Lines>, id: u32, text: String) -> Result<(), String> {
    send(&lines.open, id, text)
}

/// Ends connection `id` without waiting on a stalled write, off the AppKit main thread.
#[tauri::command]
pub(crate) async fn machine_close(lines: State<'_, Lines>, id: u32) -> Result<(), String> {
    let removed = held(&lines.open).remove(&id);
    if let Some(line) = removed {
        let _ = tauri::async_runtime::spawn_blocking(move || line.wire.close()).await;
    }
    Ok(())
}

/// This Mac's home folder, where its projects are looked for first.
#[tauri::command]
pub(crate) fn machine_home() -> Option<String> {
    std::env::var("HOME").ok()
}

#[cfg(test)]
mod tests {
    use std::io::Read as _;
    use std::os::unix::net::UnixStream;
    use std::sync::mpsc::{Receiver, RecvTimeoutError, channel};
    use std::time::{Duration, Instant};

    use serde_json::{Value, json};

    use super::{OpenLines, Shutdown, Wire, held, hold, send, target, ws};

    /// Longer than any step here takes, far under a write's own timeout.
    const SOON: Duration = Duration::from_secs(5);

    /// Connection 7 held over a socket pair: its lines, the daemon's end, and what the page hears.
    fn line() -> std::io::Result<(OpenLines, UnixStream, Receiver<Value>)> {
        let (client, daemon) = UnixStream::pair()?;
        let (reader, writer, raw) = ws::over_stream(client)?;
        let open = OpenLines::default();
        let (page, heard) = channel();
        let line = (reader, Wire::new(writer, raw));
        hold(&open, (7, "main".to_owned()), line, move |value| {
            page.send(value).is_ok()
        })?;
        Ok((open, daemon, heard))
    }

    /// The end as the page hears it, then that nothing more comes and the line is let go.
    fn only_end(open: &OpenLines, heard: &Receiver<Value>) -> Result<Value, String> {
        let end = heard.recv_timeout(SOON).map_err(|why| why.to_string())?;
        let more = heard.recv_timeout(SOON);
        assert_eq!(more, Err(RecvTimeoutError::Disconnected), "one end alone");
        let lines = held(open);
        assert!(lines.is_empty(), "a dead line is not kept");
        Ok(end)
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
    fn messages_reach_the_daemon_in_the_order_they_were_sent() -> std::io::Result<()> {
        let (open, daemon, _heard) = line()?;
        for n in 0..2000 {
            assert_eq!(send(&open, 7, n.to_string()), Ok(()));
        }
        let (mut daemon, _, _) = ws::over_stream(daemon)?;
        for n in 0..2000 {
            assert_eq!(daemon.next(), ws::Heard::Text(n.to_string()));
        }
        Ok(())
    }

    #[test]
    fn a_ping_is_answered_after_what_was_queued_before_it() -> std::io::Result<()> {
        let (open, mut daemon, _heard) = line()?;
        assert_eq!(send(&open, 7, "first".to_owned()), Ok(()));
        std::io::Write::write_all(&mut daemon, &ws::frame(0x9, b"hi", [0; 4]))?;
        let mut first = [0; 2 + 4 + 5];
        daemon.read_exact(&mut first)?;
        assert_eq!(first[0], 0x81, "the text");
        let mut pong = [0; 2 + 4 + 2];
        daemon.read_exact(&mut pong)?;
        assert_eq!(pong[0], 0x8a, "then the pong");
        Ok(())
    }

    #[test]
    fn a_close_during_a_stalled_write_returns_at_once() -> Result<(), String> {
        let (open, mut daemon, heard) = line().map_err(|why| why.to_string())?;
        // More than a socket holds, to a daemon that reads one byte: the write is under way.
        send(&open, 7, "x".repeat(8 << 20))?;
        daemon.read_exact(&mut [0]).map_err(|why| why.to_string())?;
        let asked = Instant::now();
        send(&open, 7, "queued behind it".to_owned())?;
        let open_line = held(&open).remove(&7);
        open_line.ok_or("the line is not open")?.wire.close();
        assert!(asked.elapsed() < Duration::from_secs(1), "it waited");
        only_end(&open, &heard)?;
        Ok(())
    }

    #[test]
    fn a_failed_write_is_one_end_with_its_own_words() -> Result<(), String> {
        let (open, _daemon, heard) = line().map_err(|why| why.to_string())?;
        // Nothing can be written, while the daemon is there and says nothing.
        let shut = held(&open)
            .get(&7)
            .map(|line| line.wire.raw.shutdown(Shutdown::Write).is_ok());
        assert_eq!(shut, Some(true));
        for _ in 0..3 {
            let _ = send(&open, 7, "lost".to_owned());
        }
        let broken = std::io::Error::from_raw_os_error(32).to_string();
        assert_eq!(
            only_end(&open, &heard)?,
            json!({ "end": { "clean": false, "words": broken } })
        );
        assert!(send(&open, 7, "later".to_owned()).is_err());
        Ok(())
    }

    #[test]
    fn a_closed_socket_is_removed_from_open_lines() -> Result<(), String> {
        let (open, daemon, heard) = line().map_err(|why| why.to_string())?;
        drop(daemon);
        assert_eq!(only_end(&open, &heard)?["end"]["clean"], false);
        Ok(())
    }
}
