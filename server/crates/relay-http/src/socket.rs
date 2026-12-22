//! A relay's WebSocket and the few things done to every one: a frame sent within a deadline, a
//! close with the relay's code and reason (the closing handshake of RFC 6455 section 5.5.1), a
//! wait until a moment of the relay's clock, and the word that stops its two halves.

use futures_util::{SinkExt as _, StreamExt as _};
use hyper::upgrade::Upgraded;
use hyper_util::rt::TokioIo;
use relay_application::Ticks;
use relay_domain::{Close, Moment};
use std::time::Duration;
use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};
use tokio::sync::watch;
use tokio::time::{Instant, timeout, timeout_at};
use tokio_tungstenite::WebSocketStream;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::protocol::CloseFrame;
use tokio_tungstenite::tungstenite::protocol::frame::coding::CloseCode;

/// A WebSocket on an upgraded connection.
pub(crate) type Ws = WebSocketStream<TokioIo<Upgraded>>;

/// How long a close may take: our close frame leaving and the peer's answering it.
const CLOSING: Duration = Duration::from_secs(5);

/// Sends `message` within `within`; false when the socket is gone or too slow to take it.
pub(crate) async fn send(ws: &mut Ws, message: Message, within: Duration) -> bool {
    matches!(timeout(within, ws.send(message)).await, Ok(Ok(())))
}

/// Ends `ws` with `why`'s code and reason.
pub(crate) async fn close(ws: Ws, why: Close) {
    close_as(ws, why.code(), why.reason()).await;
}

/// Ends `ws` with `code` and `reason`: the relay's own, or a close an end passed on.
pub(crate) async fn close_as(mut ws: Ws, code: u16, reason: &str) {
    let frame = CloseFrame {
        code: CloseCode::from(code),
        reason: reason.to_owned().into(),
    };
    // The connection stays open until the peer answers with its own close (RFC 6455 section
    // 5.5.1), what it sends meanwhile read and dropped. Dropped at once, a frame the peer sent
    // before it read ours (a pong to a ping it had not read yet) meets a closed connection,
    // whose reset makes the peer's system throw away our close unread: the peer would see the
    // connection cut with no code. When what comes cannot be read as frames (the rest of one
    // refused by its header), our side of the connection is ended and the bytes are drained
    // until the peer ends its side, as an HTTP server lingers. The peer may be gone already; the
    // socket is dropped either way.
    let _gone = timeout(CLOSING, async {
        if ws.close(Some(frame)).await.is_err() {
            return;
        }
        loop {
            match ws.next().await {
                Some(Ok(_)) => {}
                None => return,
                Some(Err(_)) => break,
            }
        }
        let io = ws.get_mut();
        if io.shutdown().await.is_err() {
            return;
        }
        // On the heap: every task that closes a socket would otherwise carry it in its future.
        let mut sink = vec![0u8; 16 * 1024];
        while matches!(io.read(&mut sink).await, Ok(n) if n > 0) {}
    })
    .await;
}

/// The runtime's instant of `moment` on the relay's clock.
pub(crate) fn instant(ticks: &dyn Ticks, moment: Moment) -> Instant {
    let ahead = moment.since(ticks.now()).millis();
    Instant::now()
        .checked_add(Duration::from_millis(ahead))
        .unwrap_or_else(Instant::now)
}

/// Waits until `moment`: one timer for one known due moment.
pub(crate) async fn until(ticks: &dyn Ticks, moment: Moment) {
    let _due = timeout_at(instant(ticks, moment), std::future::pending::<()>()).await;
}

/// What a task does next on its socket.
pub(crate) enum Step {
    /// Nothing.
    Nothing,
    /// Sends a frame.
    Send(Message),
    /// Sends the pong a ping left waiting.
    Flush,
    /// Ends the socket.
    End(Close),
}

/// Does `step` on `ws`; why the socket ends, if it does.
pub(crate) async fn act(ws: &mut Ws, step: Step, within: Duration) -> Option<Close> {
    match step {
        Step::Nothing => None,
        Step::Send(message) => (!send(ws, message, within).await).then_some(Close::Normal),
        Step::Flush => timeout(within, ws.flush())
            .await
            .map_or(Some(Close::Normal), |r| r.err().map(|_gone| Close::Normal)),
        Step::End(why) => Some(why),
    }
}

/// Runs one sink write bounded by `deadline`, stopping immediately if `stop_rx` triggers.
pub(crate) async fn write_raced<F, T, E>(
    op: F,
    deadline: Duration,
    stop_rx: &mut watch::Receiver<Option<T>>,
) -> bool
where
    F: Future<Output = Result<(), E>>,
{
    tokio::select! {
        biased;
        _ = stop_rx.changed() => true,
        res = timeout(deadline, op) => matches!(res, Ok(Ok(()))),
    }
}

/// Records why a socket's or a stream's halves stop: the first reason found is the one, and
/// whoever waits on `stop` wakes to it.
pub(crate) fn signal_stop<T>(stop: &watch::Sender<Option<T>>, why: T) {
    stop.send_if_modified(|found| {
        let first = found.is_none();
        if first {
            *found = Some(why);
        }
        first
    });
}
