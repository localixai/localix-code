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
        let _ended = serve_client(lines, Shell(deliver), connection, inbox, quiet).await;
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
