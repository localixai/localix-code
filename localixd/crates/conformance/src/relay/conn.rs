//! One connection of the fake relay, on a thread of its own: the request routed as the relay
//! routes it (docs/link.md, "The parts"), `GET /v1/machines` and `/v1/log` answered
//! ([`super::logs`]), an upgrade admitted ([`super::admit`]) and then handed to its route: the
//! machine's link with its hello, its spare, a stream it was asked for, or another daemon's
//! connection to a machine.

use super::Dial;
use super::admit::{bearer, challenge, proved, speaks};
use super::http::{Head, answer, switch};
use super::hub::{Admitted, Attached, Refusal, ToHub};
use super::upgraded::Upgraded;
use localixd_contracts::relay::{PROTOCOL, close};
use serde_json::Value;
use std::io::ErrorKind;
use std::net::TcpStream;
use std::sync::mpsc::{SyncSender, sync_channel};
use std::time::{Duration, Instant};
use tungstenite::protocol::frame::CloseFrame;
use tungstenite::protocol::{Role, WebSocket};
use tungstenite::{Error, Message};

/// How long one read waits before the thread looks at its commands again.
const READ_STEP: Duration = Duration::from_millis(10);
/// How long a request's head, a proof or a hello may take to come.
const WITHIN: Duration = Duration::from_secs(10);
/// The most a hello may be.
const HELLO_MOST: usize = 8 * 1024;

/// Where an upgrade goes.
enum Route {
    Link,
    Spare,
    Stream(String),
    Connect(String),
}

/// Serves one accepted connection to its end, for the relay at `origin`.
pub(super) fn serve(mut socket: TcpStream, conn: u64, origin: &str, hub: &SyncSender<ToHub>) {
    // A socket whose options cannot be set is served with the defaults.
    let _defaults = socket.set_read_timeout(Some(WITHIN));
    let _nagle = socket.set_nodelay(true);
    let Some(mut head) = Head::read(&mut socket) else {
        return;
    };
    // The endpoints are under the relay's path; anything outside it is 404, and a dial is kept
    // with the path the relay's own endpoints name it by.
    let Some(under) = head
        .path
        .strip_prefix(super::PATH)
        .filter(|rest| rest.starts_with('/'))
    else {
        return answer(&mut socket, 404, "");
    };
    head.path = under.to_owned();
    let who = bearer(head.header("authorization"), origin);
    if head.method == "GET" && head.path == "/v1/machines" {
        return machines(&mut socket, who, hub);
    }
    if head.path == "/v1/log" || head.path.starts_with("/v1/log?") {
        return super::logs::serve(&mut socket, &head, who, hub);
    }
    let mut dial = Dial {
        path: head.path.clone(),
        status: 101,
        closed: None,
        account: who.as_ref().map(|(_, account)| account.clone()),
        device: None,
        hello: None,
    };
    let refused = |socket: &mut TcpStream, mut dial: Dial, status: u16| {
        dial.status = status;
        let _gone = hub.send(ToHub::Dialled(dial));
        answer(socket, status, "");
    };
    let Some(route) = route(&head.path) else {
        return refused(&mut socket, dial, 404);
    };
    if !speaks(head.header("sec-websocket-protocol")) {
        return refused(&mut socket, dial, 426);
    }
    let Some((token, account)) = who else {
        return refused(&mut socket, dial, 401);
    };
    if !switch(&mut socket, &head, PROTOCOL) {
        return;
    }
    let mut ws = WebSocket::from_raw_socket(socket, Role::Server, None);
    let Some(device) = admitted(&mut ws, origin, &token) else {
        return shut(&mut ws, dial, close::PROOF, "proof", hub);
    };
    dial.device = Some(device.clone());
    let (commands, told) = sync_channel(1024);
    let who = Admitted {
        conn,
        token,
        account,
        device,
        commands,
    };
    let Some((attached, stream)) = routed(&mut ws, route, who, &mut dial, hub) else {
        return;
    };
    let _defaults = ws.get_ref().set_read_timeout(Some(READ_STEP));
    Upgraded::new(ws, (conn, hub), attached, stream).run(&told);
    let _stopped = hub.send(ToHub::Gone(conn));
}

/// The device a socket proves it holds the key of, answering the relay's challenge.
fn admitted(ws: &mut WebSocket<TcpStream>, origin: &str, token: &str) -> Option<String> {
    let (bytes, asked) = challenge();
    ws.send(Message::Text(asked.into())).ok()?;
    proved(&text_within(ws)?, origin, &bytes, token)
}

/// An admitted socket handed to its route: what it carries to and whether it is a stream, or
/// `None` once it was ended there. The dial is said to the hub either way.
fn routed(
    ws: &mut WebSocket<TcpStream>,
    route: Route,
    who: Admitted,
    dial: &mut Dial,
    hub: &SyncSender<ToHub>,
) -> Option<(Option<Attached>, bool)> {
    let ended = |ws: &mut WebSocket<TcpStream>, dial: &Dial, code: u16, reason: &str| {
        shut(ws, dial.clone(), code, reason, hub);
        None
    };
    let carried = match route {
        Route::Link => {
            let Some(hello) = text_within(ws).and_then(|text| hello(&text)) else {
                return ended(ws, dial, 1008, "no hello");
            };
            dial.hello = Some(hello.clone());
            // Said with the link, so a case that waited for the link reads its dial.
            let dial = dial.clone();
            let _gone = hub.send(ToHub::Linked { who, hello, dial });
            return Some((None, false));
        }
        Route::Spare => {
            let (reply, answered) = sync_channel(1);
            let held = (hub.send(ToHub::Spare(who, reply)).ok())
                .and_then(|()| answered.recv_timeout(WITHIN).ok());
            if held != Some(true) {
                return ended(ws, dial, 4403, "untrusted");
            }
            (None, true)
        }
        Route::Stream(id) => {
            let (reply, answered) = sync_channel(1);
            let claimed = (hub.send(ToHub::Claim { id, who, reply }).ok())
                .and_then(|()| answered.recv_timeout(WITHIN).ok());
            match refused(claimed) {
                Ok(attached) => (Some(attached), true),
                Err((code, reason)) => return ended(ws, dial, code, reason),
            }
        }
        Route::Connect(to) => {
            let (reply, answered) = sync_channel(1);
            let joined = (hub.send(ToHub::Connect { who, to, reply }).ok())
                .and_then(|()| answered.recv_timeout(WITHIN).ok());
            if let Err((code, reason)) = refused(joined) {
                return ended(ws, dial, code, reason);
            }
            (None, true)
        }
    };
    let _gone = hub.send(ToHub::Dialled(dial.clone()));
    Some(carried)
}

/// The hub's answer, a hub that did not answer read as the machine offline.
fn refused<T>(answer: Option<Result<T, Refusal>>) -> Result<T, Refusal> {
    answer.unwrap_or(Err((close::OFFLINE, "offline")))
}

/// Where an upgrade of `path` goes, if anywhere.
fn route(path: &str) -> Option<Route> {
    if path == "/v1/link" {
        return Some(Route::Link);
    }
    let named = |prefix: &str| {
        path.strip_prefix(prefix)
            .filter(|rest| !rest.is_empty() && !rest.contains('/'))
            .map(str::to_owned)
    };
    if let Some(id) = named("/v1/stream/") {
        return Some(if id == "spare" {
            Route::Spare
        } else {
            Route::Stream(id)
        });
    }
    named("/v1/connect/").map(Route::Connect)
}

/// `GET /v1/machines`: the bearer's account's machines online, or 401.
fn machines(socket: &mut TcpStream, who: Option<(String, String)>, hub: &SyncSender<ToHub>) {
    let Some((_, account)) = who else {
        return answer(socket, 401, "");
    };
    let (reply, answered) = sync_channel(1);
    let body = (hub.send(ToHub::Machines { account, reply }).ok())
        .and_then(|()| answered.recv_timeout(WITHIN).ok());
    match body {
        Some(body) => answer(socket, 200, &body),
        None => answer(socket, 500, ""),
    }
}

/// A hello frame's facts, `{"hello":{name,hostname,version,noise}}` within 8 KiB, each a text
/// that is not empty.
fn hello(text: &str) -> Option<Value> {
    if text.len() > HELLO_MOST {
        return None;
    }
    let value: Value = serde_json::from_str(text).ok()?;
    let hello = value.get("hello")?;
    let filled = |name: &str| hello[name].as_str().is_some_and(|text| !text.is_empty());
    ["name", "hostname", "version", "noise"]
        .into_iter()
        .all(filled)
        .then(|| hello.clone())
}

/// The next text frame, within [`WITHIN`]; `None` for anything else first or nothing in time.
fn text_within(ws: &mut WebSocket<TcpStream>) -> Option<String> {
    let until = Instant::now() + WITHIN;
    loop {
        let left = until.checked_duration_since(Instant::now())?;
        ws.get_ref()
            .set_read_timeout(Some(left.max(READ_STEP)))
            .ok()?;
        match ws.read() {
            Ok(Message::Text(text)) => return Some(text.to_string()),
            Ok(Message::Ping(_) | Message::Pong(_) | Message::Frame(_)) => {}
            Err(Error::Io(error))
                if matches!(error.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {}
            Ok(Message::Binary(_) | Message::Close(_)) | Err(_) => return None,
        }
    }
}

/// Ends an admitted socket with `code` before it carries anything, and says so.
fn shut(
    ws: &mut WebSocket<TcpStream>,
    mut dial: Dial,
    code: u16,
    reason: &str,
    hub: &SyncSender<ToHub>,
) {
    dial.closed = Some(code);
    let _gone = hub.send(ToHub::Dialled(dial));
    let frame = CloseFrame {
        code: code.into(),
        reason: reason.to_owned().into(),
    };
    // The close is the last word; a daemon already gone has nothing to hear.
    let _gone = ws.close(Some(frame));
    let _sent = ws.flush();
    let _defaults = ws.get_ref().set_read_timeout(Some(Duration::from_secs(1)));
    while ws.read().is_ok() {}
}
