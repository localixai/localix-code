//! The shell's side of an outbox against a connection that takes nothing, some or all: order
//! kept, the shell never waiting, and a connection given up exactly at its two bounds.

use std::io;

use futures::StreamExt as _;
use localixd_acp::{Deliver, Inbound, OUTBOX, outbox, serve_client};
use localixd_contracts::frame::ToClient;
use serde_json::{Value, json};
use tokio::sync::mpsc;
use tokio::time::Instant;

use super::{LATEST, MOST_BEHIND, STANDS_STILL, TooFar, Toward, room};

fn note(at: usize, bytes: usize) -> ToClient {
    let params = json!({ "at": at, "text": "x".repeat(bytes) });
    ToClient::notify("session/update", &params)
}

/// The shell of a connection nothing comes from.
struct Deaf;

impl Deliver for Deaf {
    fn deliver(&self, _frame: Inbound) -> impl Future<Output = bool> {
        std::future::ready(true)
    }
}

/// A connection whose peer reads a line only when the test does.
fn connected() -> (Toward<ToClient>, mpsc::Receiver<String>) {
    let (out, inbox) = outbox();
    let (lines, read) = mpsc::channel(1);
    let sink = futures::sink::unfold(lines, |lines: mpsc::Sender<String>, line| async move {
        lines.send(line).await.map_err(io::Error::other)?;
        Ok::<_, io::Error>(lines)
    });
    tokio::spawn(serve_client(
        (Box::pin(sink), futures::stream::pending().boxed()),
        Deaf,
        inbox,
        None,
    ));
    (Toward::new(out), read)
}

/// More than a connection's outbox, the messages it takes at once and its transport hold.
const MANY: usize = 2 * OUTBOX;

/// A connection something waits for.
async fn behind() -> (Toward<ToClient>, mpsc::Receiver<String>) {
    let (mut toward, read) = connected();
    for at in 0..MANY {
        assert_eq!(toward.send(note(at, 10)), Ok(()));
        settle().await;
    }
    assert!(!toward.waiting.is_empty());
    (toward, read)
}

/// The connection's task runs until it waits.
async fn settle() {
    for _ in 0..8 {
        tokio::task::yield_now().await;
    }
}

#[tokio::test(start_paused = true)]
async fn what_waits_goes_on_in_order_once_there_is_room() {
    let (mut toward, mut read) = behind().await;
    let reading = tokio::spawn(async move {
        let mut got = Vec::new();
        while got.len() < MANY {
            let line: Value = serde_json::from_str(&read.recv().await.unwrap()).unwrap();
            got.push(line["params"]["at"].as_u64().unwrap());
        }
        got
    });
    while !toward.waiting.is_empty() {
        room([&toward].into_iter()).await;
        assert_eq!(toward.go_on(), Ok(()));
    }
    assert_eq!((toward.bytes, toward.watched), (0, None));
    let got = reading.await.unwrap();
    assert!(got.iter().copied().eq(0..MANY as u64), "{got:?}");
}

#[tokio::test(start_paused = true)]
async fn a_connection_that_takes_nothing_is_given_up_once_it_stood_still() {
    let (mut toward, _read) = behind().await;
    let since = Instant::now();
    while toward.go_on().is_ok() {
        room([&toward].into_iter()).await;
    }
    assert_eq!(since.elapsed().as_secs(), STANDS_STILL.as_secs());
}

/// One that takes a line now and then is slow, not gone; it is let go once what it is sent is a
/// minute old.
#[tokio::test(start_paused = true)]
async fn a_connection_that_still_moves_is_kept_for_a_minute() {
    let (mut toward, mut read) = behind().await;
    let since = Instant::now();
    loop {
        tokio::time::advance(STANDS_STILL / 2).await;
        read.recv().await.unwrap();
        settle().await;
        let kept = toward.go_on();
        assert_eq!(kept.is_ok(), since.elapsed() < LATEST);
        if kept.is_err() {
            return;
        }
    }
}

/// A client back after a long turn is sent a history far larger than an outbox in one step: it
/// reads it to its end, however long that is.
#[tokio::test(start_paused = true)]
async fn a_long_history_sent_at_once_is_read_to_its_end() {
    const UPDATES: usize = 20_000;
    let (mut toward, mut read) = connected();
    for at in 0..UPDATES {
        assert_eq!(toward.send(note(at, 1000)), Ok(()));
    }
    let reading = tokio::spawn(async move {
        for at in 0..UPDATES {
            let line = read.recv().await.unwrap();
            assert!(line.contains(&format!("\"at\":{at},")), "{line}");
        }
    });
    while !toward.waiting.is_empty() {
        room([&toward].into_iter()).await;
        assert_eq!(toward.go_on(), Ok(()));
    }
    reading.await.unwrap();
}

#[tokio::test(start_paused = true)]
async fn a_connection_too_many_bytes_behind_is_given_up_with_its_next_frame() {
    let (mut toward, _read) = behind().await;
    // One frame larger than the bound may wait, as a large file's answer does.
    assert_eq!(toward.send(note(0, MOST_BEHIND)), Ok(()));
    assert_eq!(toward.send(note(1, 0)), Err(TooFar));
}

#[tokio::test(start_paused = true)]
async fn nothing_is_waited_for_while_nothing_waits() {
    let (toward, _read) = connected();
    let waited = tokio::time::timeout(STANDS_STILL * 2, room([&toward].into_iter())).await;
    assert!(waited.is_err());
}
