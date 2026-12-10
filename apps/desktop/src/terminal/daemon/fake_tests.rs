//! The stand-in for localixd's `serve` (`stand_in.rs`) as the client's tests script it: in a
//! folder of the test's own, each message answered by the test's script and kept, to be read
//! back with `sent`. The desk's tests reach it too, for what goes from the window through the
//! client.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

use serde_json::{Value, json};

use super::stand_in::{Answer, StandIn};
pub(crate) use super::stand_in::{answer, notify};

/// What the script sends back for one message the client sent.
pub(crate) type Script = Answer;

pub(crate) struct Fake {
    pub(crate) socket: PathBuf,
    heard: Arc<(Mutex<Vec<Value>>, Condvar)>,
    stand_in: StandIn,
    _dir: crate::testing::Scratch,
}

impl Fake {
    /// A serve listening now, answering by `script`.
    pub(crate) fn new(script: Script) -> Self {
        let dir = crate::testing::Scratch::new();
        // Short: a socket's path is at most 104 bytes on macOS.
        let socket = dir.path().join("s");
        let heard = Arc::default();
        let stand_in = StandIn::serve(socket.clone(), keeps(&heard, script)).unwrap();
        Self {
            socket,
            heard,
            stand_in,
            _dir: dir,
        }
    }

    /// Listens again on the same socket (as a restarted daemon does), answering by `script`.
    pub(crate) fn listen(&self, script: Script) {
        self.stand_in.listen(keeps(&self.heard, script)).unwrap();
    }

    /// Every connection dropped and the socket gone, as a daemon that stops leaves it.
    pub(crate) fn stop(&self) {
        self.stand_in.stop();
    }

    /// `message` sent unasked on every connection open, as the daemon tells every client of a
    /// change another made.
    pub(crate) fn push(&self, message: &Value) {
        self.stand_in.push(message);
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

/// `script`, keeping each message it is given in `heard` first.
fn keeps(heard: &Arc<(Mutex<Vec<Value>>, Condvar)>, script: Script) -> Script {
    let heard = Arc::clone(heard);
    Arc::new(move |message| {
        let (all, woken) = &*heard;
        all.lock().unwrap().push(message.clone());
        woken.notify_all();
        script(message)
    })
}
