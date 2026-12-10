//! A stand-in for localixd's shared `serve`, for tests only (unit tests, and the `test-server`
//! builds the integration tests run): a Unix socket that upgrades each connection to the
//! WebSocket the daemon speaks, answers `initialize` as the daemon does and every other message
//! by an `Answer`, its replies sent in order. It can send a message of its own on
//! every connection, as the daemon tells every client what another did, and drop them all, as a
//! daemon that stops does. `terminals.rs` answers as the daemon's terminals do.

use std::io::{self, BufRead as _, BufReader, Write as _};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde_json::{Value, json};

use super::{wire, ws};

mod program;
pub use program::{AGENT_EXIT, UNMARKED};
pub mod terminals;
mod words;

/// What the stand-in sends back for one message a client sent.
pub type Answer = Arc<dyn Fn(&Value) -> Vec<Value> + Send + Sync>;

/// What the stand-in sends back for one message, given what answers that connection later (a
/// wait answered once what it waits for comes).
pub(super) type Answering = Arc<dyn Fn(&Value, &Reply) -> Vec<Value> + Send + Sync>;

/// Sends a message on one connection.
pub(super) type Reply = Arc<dyn Fn(&Value) + Send + Sync>;

/// Sends a message on every connection open.
pub(super) type Push = Arc<dyn Fn(&Value) + Send + Sync>;

/// A connection's write half: what the stand-in answers and what it sends unasked take turns.
type Writer = Arc<Mutex<UnixStream>>;

/// A stand-in listening on its socket.
pub struct StandIn {
    socket: PathBuf,
    open: Arc<Mutex<Vec<Writer>>>,
}

impl StandIn {
    /// A stand-in listening on `socket` now, answering by `answer`.
    ///
    /// # Errors
    /// Why the socket could not be bound.
    pub fn serve(socket: PathBuf, answer: Answer) -> io::Result<Self> {
        Self::serve_with(socket, now(answer))
    }

    /// A stand-in listening on `socket` now, answering by `answering`, which may answer later.
    pub(super) fn serve_with(socket: PathBuf, answering: Answering) -> io::Result<Self> {
        let stand_in = Self {
            socket,
            open: Arc::default(),
        };
        stand_in.listen_with(answering)?;
        Ok(stand_in)
    }

    /// Where it listens.
    #[must_use]
    pub fn socket(&self) -> &Path {
        &self.socket
    }

    /// Listens again on the same socket (as a restarted daemon does), answering by `answer`.
    ///
    /// # Errors
    /// Why the socket could not be bound.
    pub fn listen(&self, answer: Answer) -> io::Result<()> {
        self.listen_with(now(answer))
    }

    fn listen_with(&self, answer: Answering) -> io::Result<()> {
        let _ = std::fs::remove_file(&self.socket);
        let listener = UnixListener::bind(&self.socket)?;
        let open = Arc::clone(&self.open);
        std::thread::Builder::new()
            .name("stand-in-serve".into())
            .spawn(move || {
                for stream in listener.incoming() {
                    let Ok(stream) = stream else { return };
                    let Ok(writer) = stream.try_clone() else {
                        continue;
                    };
                    let writer = Arc::new(Mutex::new(writer));
                    crate::lock(&open).push(Arc::clone(&writer));
                    let script = Arc::clone(&answer);
                    let served = std::thread::Builder::new()
                        .name("stand-in-conn".into())
                        .spawn(move || drop(serve(&stream, &writer, &script)));
                    if let Err(why) = served {
                        log::warn!("stand-in: no thread for a connection: {why}");
                    }
                }
            })?;
        Ok(())
    }

    /// Every connection dropped and the socket gone, as a daemon that stops leaves it. The
    /// socket goes first: a client that reconnects the moment its connection drops must find
    /// nothing to reach.
    pub fn stop(&self) {
        let _ = std::fs::remove_file(&self.socket);
        for writer in crate::lock(&self.open).drain(..) {
            let _ = crate::lock(&writer).shutdown(std::net::Shutdown::Both);
        }
    }

    /// `message` sent unasked on every connection open.
    pub fn push(&self, message: &Value) {
        pushed(&self.open, message);
    }

    /// What sends a message unasked on every connection, for one that outlives this call.
    pub(super) fn pusher(&self) -> Push {
        let open = Arc::clone(&self.open);
        Arc::new(move |message| pushed(&open, message))
    }
}

/// `answer`, which answers every message at once.
fn now(answer: Answer) -> Answering {
    Arc::new(move |message, _| answer(message))
}

/// `message` written to each of `open`.
fn pushed(open: &Mutex<Vec<Writer>>, message: &Value) {
    let frame = unmasked(&message.to_string());
    for writer in crate::lock(open).iter() {
        let _ = crate::lock(writer).write_all(&frame);
    }
}

impl Drop for StandIn {
    fn drop(&mut self) {
        self.stop();
    }
}

/// An answer to request `message` with `result`.
#[must_use]
pub fn answer(message: &Value, result: Value) -> Value {
    let mut answer = json!({ "jsonrpc": "2.0", "id": message["id"] });
    answer["result"] = result;
    answer
}

/// An error answer to request `message`, with the daemon's `reason` where it gives one.
#[must_use]
pub fn refusal(message: &Value, code: i64, text: &str, reason: Option<&str>) -> Value {
    let mut error = json!({ "code": code, "message": text });
    if let Some(reason) = reason {
        error["data"] = json!({ "reason": reason });
    }
    json!({ "jsonrpc": "2.0", "id": message["id"], "error": error })
}

/// A notification.
#[must_use]
pub fn notify(method: &str, params: Value) -> Value {
    let mut notification = json!({ "jsonrpc": "2.0", "method": method });
    notification["params"] = params;
    notification
}

/// One connection: the upgrade, then each message answered in turn.
fn serve(stream: &UnixStream, to: &Writer, script: &Answering) -> io::Result<()> {
    let mut head = BufReader::new(stream.try_clone()?);
    let mut key = String::new();
    loop {
        let mut line = String::new();
        if head.read_line(&mut line)? == 0 {
            return Ok(());
        }
        if let Some(value) = line.strip_prefix("Sec-WebSocket-Key:") {
            value.trim().clone_into(&mut key);
        }
        if line == "\r\n" {
            break;
        }
    }
    let accept = ws::accept(&key);
    let upgraded = format!(
        "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\
         Sec-WebSocket-Accept: {accept}\r\n\r\n"
    );
    crate::lock(to).write_all(upgraded.as_bytes())?;
    let writer = Arc::clone(to);
    let reply: Reply = Arc::new(move |message| {
        let _ = crate::lock(&writer).write_all(&unmasked(&message.to_string()));
    });
    let mut reader = ws::reader(head);
    while let ws::Heard::Text(text) = reader.next() {
        let Ok(message) = serde_json::from_str::<Value>(&text) else {
            continue;
        };
        // The script sees every message (a test's keeps them); `initialize` is the stand-in's.
        let replies = script(&message, &reply);
        let replies = match message["method"].as_str() {
            Some("initialize") => vec![answer(
                &message,
                json!({ "protocolVersion": 2,
                    "capabilities": { "_meta": { "ai.localix/protocol": wire::PROTOCOL } } }),
            )],
            _ => replies,
        };
        for reply in replies {
            crate::lock(to).write_all(&unmasked(&reply.to_string()))?;
        }
    }
    Ok(())
}

/// A text frame as a server sends it: not masked.
pub(super) fn unmasked(text: &str) -> Vec<u8> {
    let mut frame = ws::frame(0x1, text.as_bytes(), [0; 4]);
    // The mask bit off and the zero mask out: the payload, XORed with zeros, is as it was.
    if let Some(len) = frame.get_mut(1) {
        *len &= 0x7f;
    }
    let at = match frame.get(1) {
        Some(126) => 4,
        Some(127) => 10,
        _ => 2,
    };
    frame.drain(at..at + 4);
    frame
}
