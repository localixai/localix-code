//! A client's connection closed while the core still owes it answers (S6, D3): the daemon
//! closing it (its shutdown flushes every client) or cutting it (a revoked device) writes no
//! answer the core did not give. A request in flight then fails on the client's side as the
//! connection closing, never as an internal error the daemon did not have.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a broken fixture is the test's failure"
)]

use std::io;
use std::time::Duration;

use localixd_acp::{Deliver, Inbound, Outbox, ToClient, outbox, serve_client};
use tokio::sync::{mpsc, oneshot};

/// The shell's side: every frame the connection hands over.
#[derive(Clone)]
struct Shell(mpsc::Sender<Inbound>);

impl Deliver for Shell {
    async fn deliver(&self, frame: Inbound) -> bool {
        self.0.send(frame).await.is_ok()
    }
}

/// A served connection: the lines a client writes to it, the lines it writes back, its outbox,
/// and the frames it handed the shell.
struct Served {
    to_daemon: mpsc::Sender<io::Result<String>>,
    written: mpsc::Receiver<String>,
    outbox: Outbox<ToClient>,
    shell: mpsc::Receiver<Inbound>,
    task: tokio::task::JoinHandle<()>,
    _quiet: oneshot::Receiver<()>,
}

fn served() -> Served {
    let (to_daemon, mut from_client) = mpsc::channel::<io::Result<String>>(16);
    let (to_client, written) = mpsc::channel::<String>(16);
    let (out, inbox) = outbox();
    let (deliver, shell) = mpsc::channel(16);
    let (quiet, quieted) = oneshot::channel();
    let sink = futures::sink::unfold(to_client, |to_client, line: String| async move {
        to_client
            .send(line)
            .await
            .map_err(|_gone| io::Error::new(io::ErrorKind::BrokenPipe, "the client left"))?;
        Ok::<_, io::Error>(to_client)
    });
    let stream = futures::stream::poll_fn(move |context| from_client.poll_recv(context));
    let connection = out.clone();
    let served = tokio::spawn(async move {
        let lines = (Box::pin(sink), stream);
        let _ended = serve_client(lines, Shell(deliver), connection, inbox, Some(quiet)).await;
    });
    Served {
        to_daemon,
        written,
        outbox: out,
        shell,
        task: served,
        _quiet: quieted,
    }
}

/// Sends one request and waits until the shell has it: the core owes its answer from here.
async fn owed(served: &mut Served) {
    let line = r#"{"jsonrpc":"2.0","id":7,"method":"_ai.localix/daemon/info","params":{}}"#;
    served.to_daemon.send(Ok(line.to_owned())).await.unwrap();
    match served.shell.recv().await {
        Some(Inbound::Request { method, .. }) => assert_eq!(method, "_ai.localix/daemon/info"),
        _ => panic!("the request did not reach the shell"),
    }
}

/// Every line the connection wrote until it ended.
async fn written(mut served: Served) -> Vec<String> {
    let mut lines = Vec::new();
    let all = async {
        while let Some(line) = served.written.recv().await {
            lines.push(line);
        }
    };
    tokio::time::timeout(Duration::from_secs(5), all)
        .await
        .expect("the connection did not end");
    served.task.await.unwrap();
    lines
}

#[tokio::test]
async fn closed_with_an_answer_owed_writes_no_internal_error() {
    let mut served = served();
    owed(&mut served).await;
    // As the daemon's shutdown closes every client.
    served.outbox.close().await.unwrap();
    let lines = written(served).await;
    assert!(
        lines.iter().all(|line| !line.contains("-32603")),
        "the daemon answered what the core never did: {lines:?}"
    );
}

#[tokio::test]
async fn cut_with_an_answer_owed_writes_nothing() {
    let mut served = served();
    owed(&mut served).await;
    served.outbox.cut();
    let lines = written(served).await;
    assert!(lines.is_empty(), "a cut connection wrote {lines:?}");
}

#[tokio::test]
async fn drive_harness_enforces_credits_and_cut_on_stalled_transport() {
    let (_to_harness, mut from_harness) = mpsc::channel::<io::Result<String>>(1);
    // A transport sink that never accepts writes after the first buffered line.
    let (tx, _rx_never_read) = mpsc::channel::<String>(1);
    let sink = futures::sink::unfold(tx, |tx, line: String| async move {
        tx.send(line)
            .await
            .map_err(|_gone| io::Error::new(io::ErrorKind::BrokenPipe, "closed"))?;
        Ok::<_, io::Error>(tx)
    });
    let stream = futures::stream::poll_fn(move |ctx| from_harness.poll_recv(ctx));
    let (out, inbox) = outbox::<localixd_acp::ToHarness>();
    let (deliver, mut shell) = mpsc::channel(16);
    let connection = out.clone();
    let task = tokio::spawn(async move {
        let _ended = localixd_acp::drive_harness(
            (Box::pin(sink), stream),
            Shell(deliver),
            connection,
            inbox,
        )
        .await;
    });

    // Sending more than BACKLOG + OUTBOX notifications must eventually report Busy::Full
    // because drive_harness acquires Credits against the stalled transport.
    let mut hit_full = false;
    for _ in 0..(localixd_acp::BACKLOG + localixd_acp::OUTBOX + 16) {
        let note = localixd_acp::ToHarness::Notify {
            method: "session/cancel",
            params: serde_json::json!({ "sessionId": "s1" }),
        };
        if matches!(out.try_send(note), Err(localixd_acp::Busy::Full(_))) {
            hit_full = true;
            break;
        }
        tokio::task::yield_now().await;
    }
    assert!(
        hit_full,
        "stalled harness transport must backpressure outbox"
    );

    // Cutting the wedged harness ends drive_harness promptly and delivers Inbound::Closed.
    out.cut();
    tokio::time::timeout(Duration::from_secs(5), task)
        .await
        .expect("cut harness task did not exit")
        .unwrap();
    assert!(matches!(shell.recv().await, Some(Inbound::Closed)));
}

#[tokio::test]
async fn quiet_client_with_full_outbox_exits_without_deadlock() {
    let (to_daemon, mut from_client) = mpsc::channel::<io::Result<String>>(16);
    let (to_client, mut written) = mpsc::channel::<String>(1);
    let sink = futures::sink::unfold(to_client, |tx, line: String| async move {
        tx.send(line)
            .await
            .map_err(|_gone| io::Error::new(io::ErrorKind::BrokenPipe, "closed"))?;
        Ok::<_, io::Error>(tx)
    });
    let stream = futures::stream::poll_fn(move |ctx| from_client.poll_recv(ctx));
    let (out, inbox) = outbox::<ToClient>();
    let (deliver, mut shell) = mpsc::channel(16);
    let connection = out.clone();
    let task = tokio::spawn(async move {
        let _ended = serve_client(
            (Box::pin(sink), stream),
            Shell(deliver),
            connection,
            inbox,
            None,
        )
        .await;
    });

    // Negotiate ACP v1 so `session/prompt` is tracked as a turn (`owed.only_turns()`).
    let init = r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":1}}"#;
    to_daemon.send(Ok(init.to_owned())).await.unwrap();
    let Some(Inbound::Request { req: init_req, .. }) = shell.recv().await else {
        panic!("initialize did not reach shell");
    };
    out.try_send(ToClient::Answer {
        req: init_req,
        result: Ok(serde_json::json!({ "protocolVersion": 1 })),
    })
    .unwrap();
    assert!(written.recv().await.is_some());

    // Send a v1 turn request (`session/prompt`) so `owed.only_turns()` holds on EOF.
    let prompt = r#"{"jsonrpc":"2.0","id":2,"method":"session/prompt","params":{"sessionId":"s1","prompt":[]}}"#;
    to_daemon.send(Ok(prompt.to_owned())).await.unwrap();
    assert!(matches!(shell.recv().await, Some(Inbound::Request { .. })));

    // Saturate credits + outbox so `out.close()` would block if called on the same task.
    for _ in 0..(localixd_acp::BACKLOG + localixd_acp::OUTBOX + 8) {
        let note = ToClient::Notify {
            method: "session/update",
            params: serde_json::json!({}),
        };
        if matches!(out.try_send(note), Err(localixd_acp::Busy::Full(_))) {
            break;
        }
        tokio::task::yield_now().await;
    }

    // Close the client input stream while the outbox is full, then drain the client's output:
    // `serve_client` with `quiet = None` must exit cleanly without self-deadlocking on `outbox`.
    drop(to_daemon);
    let drain = tokio::spawn(async move { while written.recv().await.is_some() {} });
    tokio::time::timeout(Duration::from_secs(5), task)
        .await
        .expect("quiet client task deadlocked on full outbox")
        .unwrap();
    drain.await.unwrap();
    assert!(matches!(shell.recv().await, Some(Inbound::Closed)));
}

#[tokio::test]
async fn cut_stalled_client_exits_promptly() {
    let (_to_daemon, mut from_client) = mpsc::channel::<io::Result<String>>(1);
    let (to_client, _rx_never_read) = mpsc::channel::<String>(1);
    let sink = futures::sink::unfold(to_client, |tx, line: String| async move {
        tx.send(line)
            .await
            .map_err(|_gone| io::Error::new(io::ErrorKind::BrokenPipe, "closed"))?;
        Ok::<_, io::Error>(tx)
    });
    let stream = futures::stream::poll_fn(move |ctx| from_client.poll_recv(ctx));
    let (out, inbox) = outbox::<ToClient>();
    let (deliver, mut shell) = mpsc::channel(16);
    let connection = out.clone();
    let task = tokio::spawn(async move {
        let _ended = serve_client(
            (Box::pin(sink), stream),
            Shell(deliver),
            connection,
            inbox,
            None,
        )
        .await;
    });

    for _ in 0..(localixd_acp::BACKLOG + localixd_acp::OUTBOX + 8) {
        let note = ToClient::Notify {
            method: "session/update",
            params: serde_json::json!({}),
        };
        if matches!(out.try_send(note), Err(localixd_acp::Busy::Full(_))) {
            break;
        }
        tokio::task::yield_now().await;
    }

    out.cut();
    tokio::time::timeout(Duration::from_secs(5), task)
        .await
        .expect("cut stalled client task did not exit")
        .unwrap();
    assert!(matches!(shell.recv().await, Some(Inbound::Closed)));
}
