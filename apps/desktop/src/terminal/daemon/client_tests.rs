//! The connection against a stand-in `serve`: requests answered by id, a terminal's
//! notifications heard by its listener alone, and a daemon that restarts or cannot be started.

use std::sync::mpsc::{Receiver, SyncSender, sync_channel};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{Value, json};

use super::super::fake::{Fake, Script, answer, notify};
use super::{Client, Listener, Starter};
use crate::terminal::daemon::wire::{
    ATTACH, EXITED, FRAME, OPEN, TerminalsExitedNotification, TerminalsFrameNotification,
};

/// The serve's part: a terminal `t-1` opened, and its whole screen sent at each attach.
fn script() -> Script {
    Arc::new(|message: &Value| match message["method"].as_str() {
        Some(OPEN) => vec![answer(message, json!({ "terminalId": "t-1" }))],
        Some(ATTACH) => vec![
            answer(message, json!({})),
            notify(FRAME, frame(&message["params"]["terminalId"])),
            notify(FRAME, frame(&json!("t-other"))),
        ],
        Some("_ai.localix/terminals/close") => vec![
            answer(message, json!({})),
            notify(
                EXITED,
                json!({ "terminalId": message["params"]["terminalId"], "code": 0 }),
            ),
        ],
        _ => vec![
            json!({"jsonrpc": "2.0", "id": message["id"], "error": {"code": -32601, "message": "no such method"}}),
        ],
    })
}

fn frame(id: &Value) -> Value {
    json!({ "terminalId": id, "cols": 2, "rows": 1, "full": true, "styles": [],
        "lines": [{ "id": 1, "y": 0, "spans": [] }], "alternate": false,
        "scroll": { "total": 1, "offset": 0, "len": 1 } })
}

/// A listener that says what it heard.
struct Told(Mutex<SyncSender<String>>);

impl Listener for Told {
    fn frame(&self, frame: &TerminalsFrameNotification) {
        let _ = self
            .0
            .lock()
            .unwrap()
            .send(format!("frame {}", frame.terminal_id));
    }
    fn exited(&self, exited: &TerminalsExitedNotification) {
        let _ = self
            .0
            .lock()
            .unwrap()
            .send(format!("exited {}", exited.terminal_id));
    }
    fn told(&self, told: &super::super::told::Told) {
        let _ = self.0.lock().unwrap().send(format!("told {told:?}"));
    }
    fn lost(&self, why: &str) {
        let _ = self.0.lock().unwrap().send(format!("lost {why}"));
    }
}

fn told() -> (Arc<dyn Listener>, Receiver<String>) {
    let (to, heard) = sync_channel(16);
    (Arc::new(Told(Mutex::new(to))), heard)
}

fn next(heard: &Receiver<String>) -> String {
    heard
        .recv_timeout(Duration::from_secs(2))
        .unwrap_or_else(|_| "nothing".into())
}

fn never() -> Starter {
    Arc::new(|| Err("no localixd to start".into()))
}

#[test]
fn a_request_is_answered_and_a_terminals_frames_go_to_its_listener_alone() {
    let fake = Fake::new(script());
    let client = Client::new(fake.socket.clone(), never());
    let opened = client.call(OPEN, &json!({})).unwrap();
    assert_eq!(opened["terminalId"], "t-1");
    let (listener, heard) = told();
    client.listen("t-1", Arc::downgrade(&listener));
    client
        .call(ATTACH, &json!({ "terminalId": "t-1" }))
        .unwrap();
    assert_eq!(next(&heard), "frame t-1");
    assert!(
        heard.recv_timeout(Duration::from_millis(100)).is_err(),
        "t-other's is not its"
    );
    client.tell(
        "_ai.localix/terminals/close",
        &json!({ "terminalId": "t-1" }),
    );
    assert_eq!(next(&heard), "exited t-1");
    let refused = client.call("_ai.localix/terminals/nothing", &json!({}));
    assert_eq!(refused, Err("no such method".into()));
    assert_eq!(
        fake.sent("initialize", 1).len(),
        1,
        "one connection for all of it"
    );
}

#[test]
fn a_daemon_that_restarts_is_connected_to_again_and_its_terminals_attached() {
    let fake = Arc::new(Fake::new(script()));
    // The starter is the daemon started again: the serve listens anew.
    let again = Arc::clone(&fake);
    let start: Starter = Arc::new(move || {
        again.listen(script());
        Ok(())
    });
    let client = Client::new(fake.socket.clone(), start);
    let (listener, heard) = told();
    client.listen("t-1", Arc::downgrade(&listener));
    client
        .call(ATTACH, &json!({ "terminalId": "t-1" }))
        .unwrap();
    assert_eq!(next(&heard), "frame t-1");
    fake.stop();
    assert_eq!(
        next(&heard),
        "frame t-1",
        "attached again on the new connection"
    );
    assert_eq!(fake.sent(ATTACH, 2).len(), 2);
    assert_eq!(fake.sent("initialize", 2).len(), 2);
}

#[test]
fn a_terminal_is_lost_when_the_daemon_cannot_be_reached_again() {
    let fake = Fake::new(script());
    let client = Client::new(fake.socket.clone(), never());
    let (listener, heard) = told();
    client.listen("t-1", Arc::downgrade(&listener));
    client
        .call(ATTACH, &json!({ "terminalId": "t-1" }))
        .unwrap();
    assert_eq!(next(&heard), "frame t-1");
    fake.stop();
    assert_eq!(next(&heard), "lost no localixd to start");
}

#[test]
fn with_no_serve_the_starter_is_asked_and_its_refusal_said() {
    let fake = Fake::new(script());
    fake.stop();
    let client = Client::new(fake.socket, never());
    assert_eq!(
        client.call(OPEN, &json!({})),
        Err("no localixd to start".into())
    );
}
