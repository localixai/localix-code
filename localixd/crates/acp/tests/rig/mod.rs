//! What the connection's tests stand it between: a shell that keeps every frame handed to it, and
//! a peer whose transport takes every line, takes none, or fails, and counts its writes.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    dead_code,
    reason = "test code: a broken fixture is the test's failure, and each suite takes a part of it"
)]

use std::io;
use std::pin::Pin;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::task::{Context, Poll};
use std::time::Duration;

use futures::Sink;
use localixd_acp::{
    AcpError, Deliver, Inbound, Outbox, ToClient, ToHarness, drive_harness, outbox, serve_client,
};
use localixd_contracts::frame::ReqId;
use serde_json::Value;
use tokio::sync::{mpsc, oneshot};
use tokio::task::JoinHandle;

/// How long a test waits for what must come.
pub(crate) const SOON: Duration = Duration::from_secs(5);
/// How long it waits to see that nothing does.
pub(crate) const QUIET: Duration = Duration::from_millis(50);

/// The shell's side: every frame the connection hands over.
#[derive(Clone)]
pub(crate) struct Shell(pub(crate) mpsc::Sender<Inbound>);

impl Deliver for Shell {
    async fn deliver(&self, frame: Inbound) -> bool {
        self.0.send(frame).await.is_ok()
    }
}

/// What the peer's transport does with the lines written to it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Takes {
    /// All of them.
    All,
    /// None: the peer stopped reading, and every write waits.
    Nothing,
    /// None: the peer closed its end, and every write fails.
    Broken,
}

/// The outgoing half of the peer's transport: a line is its own once flushed.
pub(crate) struct Wire {
    takes: Takes,
    held: Vec<String>,
    lines: mpsc::Sender<String>,
    writes: Arc<AtomicUsize>,
}

impl Sink<String> for Wire {
    type Error = io::Error;

    fn poll_ready(self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<io::Result<()>> {
        match self.takes {
            Takes::All | Takes::Broken => Poll::Ready(Ok(())),
            Takes::Nothing => Poll::Pending,
        }
    }

    fn start_send(mut self: Pin<&mut Self>, line: String) -> io::Result<()> {
        self.held.push(line);
        Ok(())
    }

    fn poll_flush(mut self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<io::Result<()>> {
        if self.held.is_empty() {
            return Poll::Ready(Ok(()));
        }
        if self.takes == Takes::Broken {
            return Poll::Ready(Err(io::ErrorKind::BrokenPipe.into()));
        }
        self.writes.fetch_add(1, Ordering::Relaxed);
        for line in std::mem::take(&mut self.held) {
            self.lines
                .try_send(line)
                .expect("the test reads what is written");
        }
        Poll::Ready(Ok(()))
    }

    fn poll_close(self: Pin<&mut Self>, context: &mut Context<'_>) -> Poll<io::Result<()>> {
        self.poll_flush(context)
    }
}

/// One connection under test: the lines its peer sends and reads, the core's outbox to it, and
/// what it handed the shell.
pub(crate) struct Peer<F> {
    says: Option<mpsc::Sender<io::Result<String>>>,
    lines: mpsc::Receiver<String>,
    pub(crate) writes: Arc<AtomicUsize>,
    pub(crate) outbox: Outbox<F>,
    pub(crate) shell: mpsc::Receiver<Inbound>,
    pub(crate) ended: JoinHandle<Result<(), AcpError>>,
}

/// A client's connection whose transport `takes`, holding `queued` before it starts; a shell that
/// takes `room` frames before the next one waits.
pub(crate) fn client(takes: Takes, room: usize, queued: Vec<ToClient>) -> Peer<ToClient> {
    let (wire, stream, says, lines, writes) = transport(takes);
    let (out, inbox) = outbox();
    for frame in queued {
        out.try_send(frame).expect("room for what is queued");
    }
    let (deliver, shell) = mpsc::channel(room);
    let ended = tokio::spawn(async move {
        let (quiet, _quieted) = oneshot::channel();
        serve_client((wire, stream), Shell(deliver), inbox, Some(quiet)).await
    });
    Peer {
        says: Some(says),
        lines,
        writes,
        outbox: out,
        shell,
        ended,
    }
}

/// A harness's connection, as [`client`].
pub(crate) fn harness(takes: Takes, room: usize) -> Peer<ToHarness> {
    let (wire, stream, says, lines, writes) = transport(takes);
    let (out, inbox) = outbox();
    let (deliver, shell) = mpsc::channel(room);
    let ended =
        tokio::spawn(async move { drive_harness((wire, stream), Shell(deliver), inbox).await });
    Peer {
        says: Some(says),
        lines,
        writes,
        outbox: out,
        shell,
        ended,
    }
}

type Says = mpsc::Sender<io::Result<String>>;

fn transport(
    takes: Takes,
) -> (
    Wire,
    impl futures::Stream<Item = io::Result<String>> + Send + 'static,
    Says,
    mpsc::Receiver<String>,
    Arc<AtomicUsize>,
) {
    let (says, mut said) = mpsc::channel::<io::Result<String>>(256);
    let (lines, written) = mpsc::channel(4096);
    let writes = Arc::new(AtomicUsize::new(0));
    let wire = Wire {
        takes,
        held: Vec::new(),
        lines,
        writes: Arc::clone(&writes),
    };
    let stream = futures::stream::poll_fn(move |context| said.poll_recv(context));
    (wire, stream, says, written, writes)
}

impl<F> Peer<F> {
    /// The peer sends a line.
    pub(crate) async fn say(&self, line: impl Into<String>) {
        let says = self.says.as_ref().expect("the peer has not left");
        says.send(Ok(line.into())).await.unwrap();
    }

    /// The peer sends nothing more.
    pub(crate) fn leave(&mut self) {
        self.says = None;
    }

    /// The next frame the shell is handed.
    pub(crate) async fn heard(&mut self) -> Inbound {
        tokio::time::timeout(SOON, self.shell.recv())
            .await
            .expect("nothing reached the shell")
            .expect("the connection is gone")
    }

    /// The next request the shell is handed: its number, its method and its params.
    pub(crate) async fn request(&mut self) -> (ReqId, String, Value) {
        match self.heard().await {
            Inbound::Request {
                req,
                method,
                params,
            } => (req, method, params),
            other @ (Inbound::Notification { .. } | Inbound::Answer { .. } | Inbound::Closed) => {
                panic!("not a request: {other:?}")
            }
        }
    }

    /// The next line written to the peer.
    pub(crate) async fn read(&mut self) -> Value {
        let line = tokio::time::timeout(SOON, self.lines.recv())
            .await
            .expect("nothing was written")
            .expect("the connection is gone");
        serde_json::from_str(&line).expect("a line is one JSON value")
    }

    /// Whether nothing is written to the peer for a while.
    pub(crate) async fn reads_nothing(&mut self) -> bool {
        tokio::time::timeout(QUIET, self.lines.recv())
            .await
            .is_err()
    }
}
