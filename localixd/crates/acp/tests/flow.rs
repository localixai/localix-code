//! What a connection does with a peer or a shell that does not keep up, and at its end (S6, P2,
//! D3): neither way waits for the other, what waits together goes out in one write, and every
//! request in flight is answered once before the close is said.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a broken fixture is the test's failure"
)]

mod rig;

use std::sync::atomic::Ordering;
use std::time::Duration;

use localixd_acp::{BACKLOG, Deliver, Inbound, OUTBOX, ToClient, ToHarness, outbox};
use localixd_contracts::frame::{AskId, ReqId};
use rig::{SOON, Takes, client, harness};
use serde_json::{Value, json};

fn note(at: usize) -> ToClient {
    ToClient::notify("session/update", &json!({ "at": at }))
}

/// A write is a system call: a turn's updates that wait together share one.
#[tokio::test]
async fn frames_that_wait_together_go_out_in_order_in_a_few_writes() {
    const FRAMES: usize = 200;
    let mut peer = client(Takes::All, 16, (0..FRAMES).map(note).collect());
    for at in 0..FRAMES {
        assert_eq!(peer.read().await["params"]["at"], at);
    }
    let writes = peer.writes.load(Ordering::Relaxed);
    let few = FRAMES.div_ceil(BACKLOG) + 1;
    assert!(writes <= few, "{FRAMES} frames took {writes} writes");
}

#[tokio::test]
async fn a_client_that_stopped_reading_is_still_heard() {
    let mut peer = client(Takes::Nothing, 16, (0..OUTBOX).map(note).collect());
    for id in 1..=3 {
        let line = json!({ "jsonrpc": "2.0", "id": id, "method": "session/cancel" });
        peer.say(line.to_string()).await;
        assert_eq!(peer.request().await.0, ReqId::new(id));
    }
}

#[tokio::test]
async fn a_shell_that_is_busy_does_not_hold_what_goes_out() {
    let mut peer = client(Takes::All, 1, Vec::new());
    // One frame in the shell's mailbox, the next waiting for room in it, the rest unread.
    for id in 1..=5 {
        peer.say(json!({ "jsonrpc": "2.0", "id": id, "method": "m" }).to_string())
            .await;
    }
    for at in 0..3 {
        peer.outbox.send(note(at)).await.unwrap();
        assert_eq!(peer.read().await["params"]["at"], at);
    }
    for id in 1..=5 {
        assert_eq!(peer.request().await.0, ReqId::new(id));
    }
}

/// Takes every frame at once, as a shell with nothing else to do.
struct Idle;

impl Deliver for Idle {
    fn deliver(&self, _frame: Inbound) -> impl Future<Output = bool> {
        std::future::ready(true)
    }
}

/// A harness that never pauses still hears the person's cancel.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_harness_that_never_pauses_is_still_spoken_to() {
    let update = r#"{"jsonrpc":"2.0","method":"session/update","params":{}}"#;
    let flood = futures::stream::repeat_with(move || Ok(update.to_owned()));
    let (lines, mut written) = tokio::sync::mpsc::channel(16);
    let sink = Box::pin(futures::sink::unfold(
        lines,
        |lines, line: String| async move {
            lines.send(line).await.map_err(std::io::Error::other)?;
            Ok::<_, std::io::Error>(lines)
        },
    ));
    let (out, inbox) = outbox::<ToHarness>();
    let task =
        tokio::spawn(async move { localixd_acp::drive_harness((sink, flood), Idle, inbox).await });
    for _ in 0..10 {
        let cancel = ToHarness::Notify {
            method: "session/cancel",
            params: json!({ "sessionId": "s" }),
        };
        out.send(cancel).await.unwrap();
        let line = tokio::time::timeout(Duration::from_secs(1), written.recv())
            .await
            .expect("the flood held the cancel back")
            .unwrap();
        assert!(line.contains("session/cancel"));
    }
    out.cut();
    let _ended = tokio::time::timeout(SOON, task).await.unwrap().unwrap();
}

fn ask(number: u64) -> ToHarness {
    ToHarness::Request {
        ask: AskId::new(number),
        method: "session/prompt",
        params: json!({}),
    }
}

#[tokio::test]
async fn every_request_in_flight_fails_once_before_the_close_is_said() {
    let mut peer = harness(Takes::All, 16);
    for number in [4, 2, 9] {
        peer.outbox.send(ask(number)).await.unwrap();
    }
    let answered = peer.read().await["id"].clone();
    for _ in 0..2 {
        peer.read().await;
    }
    peer.say(json!({ "jsonrpc": "2.0", "id": answered, "result": {} }).to_string())
        .await;
    peer.leave();
    assert!(
        matches!(peer.heard().await, Inbound::Answer { ask, result: Ok(_) } if ask == AskId::new(4))
    );
    let mut failed = Vec::new();
    for _ in 0..2 {
        let Inbound::Answer {
            ask,
            result: Err(_),
        } = peer.heard().await
        else {
            panic!("a request in flight was not failed");
        };
        failed.push(ask.get());
    }
    failed.sort_unstable();
    assert_eq!(failed, [2, 9]);
    assert_eq!(peer.heard().await, Inbound::Closed);
    assert!(peer.shell.recv().await.is_none());
}

/// The number of the request `heard` says failed.
fn failed(heard: Inbound) -> u64 {
    match heard {
        Inbound::Answer {
            ask,
            result: Err(_),
        } => ask.get(),
        other @ (Inbound::Request { .. }
        | Inbound::Notification { .. }
        | Inbound::Answer { .. }
        | Inbound::Closed) => panic!("no failure: {other:?}"),
    }
}

/// A harness that ends as the core writes to it: what it said last is still in its pipe.
#[tokio::test]
async fn a_harness_that_reads_no_more_is_heard_to_its_end() {
    let mut peer = harness(Takes::Broken, 16);
    peer.outbox.send(ask(1)).await.unwrap();
    // The write fails before the rest of what the harness said is read.
    tokio::time::sleep(rig::QUIET).await;
    // A line it could be told is no message, were it still reading.
    peer.say("closing down").await;
    for at in 0..3 {
        let line = json!({ "jsonrpc": "2.0", "method": "session/update", "params": { "at": at } });
        peer.say(line.to_string()).await;
        let note = Inbound::Notification {
            method: "session/update".into(),
            params: json!({ "at": at }),
        };
        assert_eq!(peer.heard().await, note);
    }
    // Asked of a harness that no longer reads, a request fails at once; the one written to it
    // before fails as it ends.
    peer.outbox.send(ask(2)).await.unwrap();
    assert_eq!(failed(peer.heard().await), 2);
    peer.leave();
    assert_eq!(failed(peer.heard().await), 1);
    assert_eq!(peer.heard().await, Inbound::Closed);
    assert!(
        peer.ended.await.unwrap().is_err(),
        "the failed write is said"
    );
}

/// A client that closed its input is answered everything it asked, the last answer written out.
#[tokio::test]
async fn a_client_that_says_no_more_is_answered_before_the_close() {
    let mut peer = client(Takes::All, 16, Vec::new());
    peer.say(r#"{"jsonrpc":"2.0","id":1,"method":"m"}"#).await;
    let (req, ..) = peer.request().await;
    peer.leave();
    assert!(peer.reads_nothing().await);
    peer.outbox
        .send(ToClient::answer(req, Ok(Value::Bool(true))))
        .await
        .unwrap();
    assert_eq!(peer.read().await["result"], true);
    assert_eq!(peer.heard().await, Inbound::Closed);
}
