//! Reading what the relay sends a test's socket: the next frame within five seconds, text (the
//! log's tips skipped or not), binary, and the close's code and reason. Every wait that skips
//! frames is bounded as a whole: the relay pings each socket every half second in these tests,
//! so a wait bounded per frame alone would never end when the frame it waits for never comes.

use super::harness::Client;
use futures_util::StreamExt as _;
use std::time::Duration;
use tokio::time::timeout;
use tokio_tungstenite::tungstenite::Message;

/// How long one wait that skips frames may take in all.
const WAIT: Duration = Duration::from_secs(10);

/// `wait` done within `WAIT`, or the test fails naming `what`.
pub(crate) async fn within<T>(what: &str, wait: impl Future<Output = T>) -> T {
    timeout(WAIT, wait)
        .await
        .unwrap_or_else(|_| panic!("{what} within {} s", WAIT.as_secs()))
}

/// The next frame within five seconds; none when the socket ended.
pub(crate) async fn next(ws: &mut Client) -> Option<Message> {
    timeout(Duration::from_secs(5), ws.next())
        .await
        .expect("a frame within 5 s")?
        .ok()
}

/// The next text frame but the log's tips, skipping pings and pongs: a device of the account
/// trusted by `proven` tells every link.
pub(crate) async fn next_text(ws: &mut Client) -> String {
    within("a text frame but the log's tips", async {
        loop {
            let text = next_frame(ws).await;
            if !text.starts_with(r#"{"log":"#) {
                return text;
            }
        }
    })
    .await
}

/// The next text frame, skipping pings and pongs.
pub(crate) async fn next_frame(ws: &mut Client) -> String {
    within("a text frame", async {
        loop {
            match next(ws).await {
                Some(Message::Text(text)) => return text.to_string(),
                Some(Message::Ping(_) | Message::Pong(_)) => {}
                other => panic!("a text frame, got {other:?}"),
            }
        }
    })
    .await
}

/// The next binary frame, skipping pings and pongs, and the relay's word on a stream's client
/// that begins a machine's end of every stream (`client.rs` holds the word itself).
pub(crate) async fn next_binary(ws: &mut Client) -> Vec<u8> {
    within("a binary frame", async {
        loop {
            match next(ws).await {
                Some(Message::Binary(data)) => return data.to_vec(),
                Some(Message::Ping(_) | Message::Pong(_)) => {}
                Some(Message::Text(word)) if word.starts_with(r#"{"client":"#) => {}
                other => panic!("a binary frame, got {other:?}"),
            }
        }
    })
    .await
}

/// The code and reason the socket is closed with, skipping other frames; the close answered, as
/// any client does, by reading on until the socket ends (the relay holds a connection until its
/// close is answered).
pub(crate) async fn closed(ws: &mut Client) -> (u16, String) {
    within("a close frame, answered", async {
        loop {
            match next(ws).await {
                Some(Message::Close(Some(frame))) => {
                    while let Some(Ok(_)) = ws.next().await {}
                    return (frame.code.into(), frame.reason.to_string());
                }
                Some(Message::Close(None)) | None => panic!("closed without a code"),
                Some(_) => {}
            }
        }
    })
    .await
}
