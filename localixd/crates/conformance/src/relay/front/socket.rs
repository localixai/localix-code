//! A WebSocket through the front: the upgrade passed to the relay as it came and its answer passed
//! back, kept as a dial (its path, status and account); a refused one ends there. Upgraded, both
//! connections become WebSocket streams, the front the relay's client on one and the daemon's or page's
//! server on the other, and [`super::pump`] carries the frames between them.

use super::super::{Dial, Seen};
use super::pump::Pump;
use super::state::Open;
use super::{Front, Head, Kind, account_of};
use std::sync::Arc;
use tokio::io::AsyncWriteExt as _;
use tokio::net::TcpStream;
use tokio::sync::{mpsc, watch};
use tokio_tungstenite::WebSocketStream;
use tokio_tungstenite::tungstenite::protocol::{Role, WebSocketConfig};

/// The most a frame may be on either side: past the relay's own 32 MiB, so the relay decides.
const FRAME_MOST: usize = 64 * 1024 * 1024;

/// How many commands a socket may have waiting.
const COMMANDS: usize = 64;

/// The case's mark on a stream it opened itself, so it learns that stream's number.
pub(crate) const CASE_HEADER: &str = "x-conformance-case";

/// Passes the upgrade `head` from `down` to the relay, then carries the socket.
pub(crate) async fn upgrade(
    front: Arc<Front>,
    mut down: TcpStream,
    head: Head,
    stop: watch::Receiver<bool>,
) {
    let Ok(mut up) = TcpStream::connect(("127.0.0.1", front.upstream)).await else {
        return;
    };
    let mut sent = head.raw.clone();
    sent.extend_from_slice(&head.rest);
    if up.write_all(&sent).await.is_err() {
        return;
    }
    let Some(answer) = Head::read(&mut up).await else {
        return;
    };
    let status = answer.second.parse().unwrap_or(0);
    if down.write_all(&answer.raw).await.is_err() {
        return;
    }
    let kind = Kind::of(&head.under());
    let dial = dial(&front, &head, status).await;
    if status != 101 {
        // What the relay said with its refusal, then the connection's end.
        let _rest = down.write_all(&answer.rest).await;
        return;
    }
    let config = WebSocketConfig::default()
        .max_message_size(Some(FRAME_MOST))
        .max_frame_size(Some(FRAME_MOST));
    let down = WebSocketStream::from_raw_socket(down, Role::Server, Some(config)).await;
    let up =
        WebSocketStream::from_partially_read(up, answer.rest, Role::Client, Some(config)).await;
    let (tx, rx) = mpsc::channel(COMMANDS);
    let case = head.header(CASE_HEADER).map(str::to_owned);
    let (id, number, tamper) = front
        .change(|state| {
            let id = state.id();
            state.open.insert(
                id,
                Open {
                    kind: kind.clone(),
                    dial,
                    admitted: false,
                    tx,
                    first: None,
                    partner: None,
                    direct: false,
                },
            );
            let number = (kind == Kind::Client).then(|| {
                state.streams += 1;
                state.streams
            });
            if let (Some(case), Some(number)) = (case, number) {
                state.cases.insert(case, number);
            }
            (id, number, state.tamper.clone())
        })
        .await;
    let token = head.bearer().map(str::to_owned);
    let pump = Pump::new(
        Arc::clone(&front),
        (id, kind, number),
        (down, up),
        (rx, stop),
    );
    pump.with(tamper, token).run().await;
    front
        .change(|state| {
            state.open.remove(&id);
            state.pairings.retain(|(_, said)| *said != id);
        })
        .await;
}

/// Keeps the dial of `head`, answered `status`: its index.
async fn dial(front: &Front, head: &Head, status: u16) -> usize {
    let dial = Dial {
        path: head.under(),
        status,
        closed: None,
        account: head.bearer().and_then(account_of),
        device: None,
        hello: None,
    };
    front
        .change(|state| {
            state.dials.push(dial);
            state.dials.len() - 1
        })
        .await
}

/// Keeps one frame of client stream `stream` as it passed.
pub(crate) fn seen(stream: usize, way: super::super::Way, frame: &[u8]) -> Seen {
    Seen {
        stream,
        way,
        frame: frame.to_vec(),
    }
}
