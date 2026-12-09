//! A stand-in for localixd's `serve` in the client's tests: a Unix socket in a folder of the
//! test's own that upgrades a connection to a WebSocket, answers `initialize` as the daemon
//! does, hands every other message to the test's script for what to send back, and keeps what
//! it was sent. It can drop its connections, as a daemon that restarts does, and send a
//! notification of its own, as the daemon tells what another client did. The desk's tests
//! reach it too, for what goes from the window through the client.

use std::collections::BTreeMap;
use std::io::{BufRead as _, BufReader, Write as _};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::PathBuf;
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

use serde_json::{Value, json};

use super::ws;

/// What the script sends back for one message the client sent.
pub(crate) type Script = Arc<dyn Fn(&Value) -> Vec<Value> + Send + Sync>;

pub(crate) struct Fake {
    pub(crate) socket: PathBuf,
    heard: Arc<(Mutex<Vec<Value>>, Condvar)>,
    open: Arc<Mutex<Vec<UnixStream>>>,
    _dir: crate::testing::Scratch,
}

impl Fake {
    /// A serve listening now, answering by `script`.
    pub(crate) fn new(script: Script) -> Self {
        let dir = crate::testing::Scratch::new();
        // Short: a socket's path is at most 104 bytes on macOS.
        let socket = dir.path().join("s");
        let fake = Self {
            socket,
            heard: Arc::default(),
            open: Arc::default(),
            _dir: dir,
        };
        fake.listen(script);
        fake
    }

    /// Listens again on the same socket (as a restarted daemon does), answering by `script`.
    pub(crate) fn listen(&self, script: Script) {
        let _ = std::fs::remove_file(&self.socket);
        let listener = UnixListener::bind(&self.socket).unwrap();
        let (heard, open) = (Arc::clone(&self.heard), Arc::clone(&self.open));
        std::thread::Builder::new()
            .name("fake-serve".into())
            .spawn(move || {
                for stream in listener.incoming() {
                    let Ok(stream) = stream else { return };
                    open.lock().unwrap().push(stream.try_clone().unwrap());
                    let (heard, script) = (Arc::clone(&heard), Arc::clone(&script));
                    std::thread::Builder::new()
                        .name("fake-conn".into())
                        .spawn(move || serve(&stream, &heard, &script))
                        .unwrap();
                }
            })
            .unwrap();
    }

    /// Every connection dropped and the socket gone, as a daemon that stops leaves it. The
    /// socket goes first: a client that reconnects the moment its connection drops must find
    /// nothing to reach, not this listener still bound.
    pub(crate) fn stop(&self) {
        let _ = std::fs::remove_file(&self.socket);
        for stream in self.open.lock().unwrap().drain(..) {
            let _ = stream.shutdown(std::net::Shutdown::Both);
        }
    }

    /// `message` sent unasked on every connection open, as the daemon tells every client of a
    /// change another made.
    pub(crate) fn push(&self, message: &Value) {
        for mut stream in self.open.lock().unwrap().iter() {
            let _ = stream.write_all(&unmasked(&message.to_string()));
        }
    }

    /// The messages of `method` the client sent, once there are `count`, within two seconds.
    pub(crate) fn sent(&self, method: &str, count: usize) -> Vec<Value> {
        let (heard, woken) = &*self.heard;
        let until = Instant::now() + Duration::from_secs(2);
        let mut all = heard.lock().unwrap();
        loop {
            let of: Vec<Value> = (all.iter())
                .filter(|m| m["method"] == method)
                .cloned()
                .collect();
            let left = until.saturating_duration_since(Instant::now());
            if of.len() >= count || left.is_zero() {
                return of;
            }
            all = woken.wait_timeout(all, left).unwrap().0;
        }
    }
}

/// A serve keeping `kept`, as localixd keeps the prefs: a set answers every setting after it
/// and tells the change to every client, the caller included. The key `desktop.full` is
/// refused, as a key past the daemon's limits is.
pub(crate) fn keeping(kept: &Arc<Mutex<BTreeMap<String, Value>>>) -> Script {
    let kept = Arc::clone(kept);
    Arc::new(move |message: &Value| {
        let mut kept = kept.lock().unwrap();
        match message["method"].as_str() {
            Some("_ai.localix/prefs/get") => vec![answer(message, json!({ "prefs": *kept }))],
            Some("_ai.localix/prefs/set") if message["params"]["key"] == "desktop.full" => {
                vec![json!({
                    "jsonrpc": "2.0", "id": message["id"],
                    "error": { "code": -32602, "message": "localixd keeps at most 256 settings" },
                })]
            }
            Some("_ai.localix/prefs/set") => {
                let (key, value) = (&message["params"]["key"], &message["params"]["value"]);
                let key = key.as_str().unwrap_or_default().to_owned();
                if value.is_null() {
                    kept.remove(&key);
                } else {
                    kept.insert(key, value.clone());
                }
                vec![
                    answer(message, json!({ "prefs": *kept })),
                    notify("_ai.localix/prefs/changed", json!({ "prefs": *kept })),
                ]
            }
            _ => vec![json!({ "jsonrpc": "2.0", "id": message["id"],
                "error": { "code": -32601, "message": "no such method" } })],
        }
    })
}

/// An answer to request `message` with `result`.
pub(crate) fn answer(message: &Value, result: Value) -> Value {
    let mut answer = json!({ "jsonrpc": "2.0", "id": message["id"] });
    answer["result"] = result;
    answer
}

/// A notification.
pub(crate) fn notify(method: &str, params: Value) -> Value {
    let mut notification = json!({ "jsonrpc": "2.0", "method": method });
    notification["params"] = params;
    notification
}

fn serve(stream: &UnixStream, heard: &(Mutex<Vec<Value>>, Condvar), script: &Script) {
    let mut to = stream.try_clone().unwrap();
    let mut head = BufReader::new(stream.try_clone().unwrap());
    let mut key = String::new();
    loop {
        let mut line = String::new();
        if head.read_line(&mut line).unwrap_or(0) == 0 {
            return;
        }
        if let Some(value) = line.strip_prefix("Sec-WebSocket-Key:") {
            key = value.trim().to_owned();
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
    to.write_all(upgraded.as_bytes()).unwrap();
    let mut reader = ws::reader(head);
    while let ws::Heard::Text(text) = reader.next() {
        let message: Value = serde_json::from_str(&text).unwrap();
        let replies = match message["method"].as_str() {
            Some("initialize") => vec![answer(
                &message,
                json!({ "protocolVersion": 2, "capabilities": { "_meta": { "ai.localix/protocol": 5 } } }),
            )],
            _ => script(&message),
        };
        {
            let (all, woken) = heard;
            all.lock().unwrap().push(message);
            woken.notify_all();
        }
        for reply in replies {
            if to.write_all(&unmasked(&reply.to_string())).is_err() {
                return;
            }
        }
    }
}

/// A text frame as a server sends it: not masked.
pub(super) fn unmasked(text: &str) -> Vec<u8> {
    let mut frame = ws::frame(0x1, text.as_bytes(), [0; 4]);
    // The mask bit off and the zero mask out: the payload, XORed with zeros, is as it was.
    frame[1] &= 0x7f;
    let at = match frame[1] {
        126 => 4,
        127 => 10,
        _ => 2,
    };
    frame.drain(at..at + 4);
    frame
}
