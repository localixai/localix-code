//! A served stream's bounds in time, on tokio's paused clock: the stream itself over an in-memory
//! socket, its peer a client that only reads, the shell the test's own mailbox.

use std::path::Path;
use std::time::Duration;

use futures::SinkExt as _;
use localixd_channels::{Dialled, Role};
use localixd_contracts::relay::{PROTOCOL, RECORD_BYTES};
use localixd_e2e::ik::{IkAwaitingAnswer, IkInitiator};
use localixd_e2e::respond::{self, First};
use localixd_e2e::wire::Header;
use localixd_e2e::{FrameChannel, FrameOptions, KeyPair, Start};
use localixd_transport::{StreamSocket, read_request};
use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _, DuplexStream};
use tokio::time::Instant;

use super::*;
use crate::link::Ask;
use crate::link::answer::Acp;

mod files;

const UPGRADE: &str = "GET /v1/local HTTP/1.1\r\nHost: h\r\nUpgrade: websocket\r\n\
                       Connection: Upgrade\r\nSec-WebSocket-Version: 13\r\n\
                       Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n";

/// The device's end of a stream served to `local`'s grant, and what its carrier stands on.
struct Peer {
    socket: DuplexStream,
    mail: mpsc::Receiver<Mail<Accepted>>,
    _orders: mpsc::Sender<Order>,
}

/// Finds files as the daemon does, one with no folder of its own.
fn finder() -> Finder {
    crate::files::reading::finder(Path::new("/no/such/daemon"))
}

/// A keeper that lets the device do all `local` may, at each ask.
fn keeper() -> mpsc::Sender<KeeperMail> {
    let (keeper, mut asks) = mpsc::channel(8);
    tokio::spawn(async move {
        while let Some(mail) = asks.recv().await {
            if let KeeperMail::Ask(Ask::Grant { reply, .. }) = mail {
                drop(reply.send(Some(DeviceGrant::local())));
            }
        }
    });
    keeper
}

/// A stream's socket as the port upgrades it, and its peer's end.
async fn upgraded() -> (DuplexStream, StreamSocket) {
    let (mut socket, ours) = tokio::io::duplex(1 << 20);
    socket.write_all(UPGRADE.as_bytes()).await.unwrap();
    let request = read_request(ours).await.unwrap();
    let upgraded = request.upgrade_stream(RECORD_BYTES, PROTOCOL).await;
    let mut head = Vec::new();
    while !head.ends_with(b"\r\n\r\n") {
        head.push(socket.read_u8().await.unwrap());
    }
    (socket, upgraded.unwrap())
}

/// Serves a stream whose handshake opened its `acp` channel (`IK`), or did not (a pairing).
async fn served(opened: bool) -> Peer {
    let mut endpoint = Endpoint::new(Role::Machine);
    let (record, _awaiting, verdict) = handshake();
    let acp = opened.then(|| {
        endpoint.receive(&record).unwrap();
        endpoint
            .accept(1, (b"", localixd_channels::Class::Interactive), ACP)
            .unwrap();
        (1, Vec::new())
    });
    let channel = verdict.admit(FrameOptions::records()).unwrap().channel;
    carried(channel, endpoint, acp).await
}

/// Serves a stream whose device speaks: its channel's keys and its channels.
async fn served_to_device() -> (Peer, FrameChannel, Dialled) {
    let mut endpoint = Endpoint::new(Role::Machine);
    let (mut dialled, record) = Dialled::open(b"", b"{}").unwrap();
    let (awaiting, verdict) = opening(&record);
    endpoint.receive(&record).unwrap();
    endpoint
        .accept(1, (b"", localixd_channels::Class::Interactive), ACP)
        .unwrap();
    let answer = endpoint.session().next_record().unwrap();
    let opened = (verdict.admit_saying(FrameOptions::records(), &answer)).unwrap();
    let (session, said) = awaiting.read_answer(&opened.reply).unwrap();
    dialled.answered(&said).unwrap();
    let peer = carried(opened.channel, endpoint, Some((1, Vec::new()))).await;
    (peer, session.into_channel(FrameOptions::records()), dialled)
}

/// A device's message 1 with its `acp` channel, both ends of it.
fn handshake() -> (Vec<u8>, IkAwaitingAnswer, respond::IkVerdict) {
    let (_dialled, record) = Dialled::open(b"", b"{}").unwrap();
    let (awaiting, verdict) = opening(&record);
    (record, awaiting, verdict)
}

/// Message 1 carrying `record`: the device's wait for its answer, and the machine's verdict.
fn opening(record: &[u8]) -> (IkAwaitingAnswer, respond::IkVerdict) {
    let (machine, device) = (
        KeyPair::from_secret(&[1; 32]),
        KeyPair::from_secret(&[2; 32]),
    );
    let prologue = Header::Open.prologue();
    let (awaiting, message) = IkInitiator::new(Start::new(&device, &prologue), &machine.public())
        .and_then(|start| start.write_first(record))
        .unwrap();
    let first = respond::first(&machine, &Header::Open.frame(&message));
    let Ok(First::Open(verdict)) = first else {
        panic!("message 1 did not open");
    };
    (awaiting, verdict)
}

/// The carrier of a stream whose handshake left it `channel`, `endpoint` and `acp`.
async fn carried(channel: FrameChannel, endpoint: Endpoint, acp: Option<Acp>) -> Peer {
    let (socket, upgraded) = upgraded().await;
    let (sender, frames) = upgraded.split();
    let (mailbox, mail) = mpsc::channel(8);
    let (order, orders) = mpsc::channel(1);
    let served = Served {
        grant: DeviceGrant::local(),
        channel,
        endpoint,
        acp,
    };
    let log = Logger::from_env(None);
    let to = To {
        mailbox,
        keeper: keeper(),
        find: finder(),
        twin: Twin::new(std::collections::BTreeMap::new(), std::path::PathBuf::new()),
        log,
    };
    tokio::spawn(serve(sender, frames, Held::default(), served, orders, to));
    Peer {
        socket,
        mail,
        _orders: order,
    }
}

impl Peer {
    /// Reads the machine's WebSocket frames until its close: the bytes of records before it, its
    /// code and reason.
    async fn closed(&mut self) -> (usize, u16, String) {
        let mut records = 0;
        loop {
            let kind = self.socket.read_u8().await.unwrap() & 0x0f;
            let length = match self.socket.read_u8().await.unwrap() {
                126 => usize::from(self.socket.read_u16().await.unwrap()),
                127 => usize::try_from(self.socket.read_u64().await.unwrap()).unwrap(),
                short => usize::from(short),
            };
            let mut body = vec![0; length];
            self.socket.read_exact(&mut body).await.unwrap();
            if kind == 8 {
                let code = u16::from_be_bytes([body[0], body[1]]);
                return (records, code, String::from_utf8(body.split_off(2)).unwrap());
            }
            records += length;
        }
    }
}

/// "a pairing's device opens its `acp` channel within 30 seconds, or its stream is closed": no
/// stream the core does not know goes on (S1, S6).
#[tokio::test(start_paused = true)]
async fn a_stream_with_no_acp_channel_is_closed_in_time() {
    let started = Instant::now();
    let mut peer = served(false).await;
    let closed = tokio::time::timeout(Duration::from_secs(3600), peer.closed()).await;
    let (_, code, reason) = closed.expect("the stream went on with no acp channel");
    assert_eq!((code, reason.as_str()), (1008, "no acp in time"));
    assert_eq!(started.elapsed().as_secs(), 30);
    assert!(peer.mail.try_recv().is_err(), "the shell was told nothing");
}

/// A page that opens its stream and never starts the handshake is closed within 30 seconds, and
/// told why (S6).
#[tokio::test(start_paused = true)]
async fn a_stream_with_no_handshake_is_closed_in_time() {
    let started = Instant::now();
    let (socket, upgraded) = upgraded().await;
    let (mailbox, mail) = mpsc::channel(1);
    let (order, orders) = mpsc::channel(1);
    let responder = crate::link::answer::Responder {
        identity: Arc::new(KeyPair::from_secret(&[1; 32])),
        keeper: keeper(),
        mailbox,
        find: finder(),
        twin: Twin::new(std::collections::BTreeMap::new(), std::path::PathBuf::new()),
        log: Logger::from_env(None),
        trust: None,
        via: crate::access_log::Via::Link,
        link: None,
    };
    tokio::spawn(crate::link::local::serve(upgraded, responder, orders));
    let mut peer = Peer {
        socket,
        mail,
        _orders: order,
    };
    let closed = tokio::time::timeout(Duration::from_secs(3600), peer.closed()).await;
    let (_, code, reason) = closed.expect("the stream went on with no handshake");
    assert_eq!((code, reason.as_str()), (1008, "no handshake in time"));
    assert_eq!(started.elapsed().as_secs(), 30);
    assert!(peer.mail.try_recv().is_err(), "the shell was told nothing");
}

/// A stream whose handshake opened the channel stays, however long its device says nothing.
#[tokio::test(start_paused = true)]
async fn a_stream_with_its_acp_channel_waits_for_its_device() {
    let mut peer = served(true).await;
    let opened = peer.mail.recv().await;
    assert!(matches!(opened, Some(Mail::Open(_))));
    let closed = tokio::time::timeout(Duration::from_secs(3600), peer.closed()).await;
    assert!(closed.is_err(), "{closed:?}");
}

/// A message of `length` characters that deflates little: what a client is sent in megabytes.
fn message(length: usize) -> String {
    let mut state = 0x9e37_79b9_7f4a_7c15_u64;
    (0..length)
        .map(|_| {
            state ^= state << 13;
            state ^= state >> 7;
            state ^= state << 17;
            char::from(b'0' + u8::try_from(state % 75).unwrap())
        })
        .collect()
}

/// The shell's end of the stream's connection.
async fn connection(peer: &mut Peer) -> Accepted {
    let Some(Mail::Open(accepted)) = peer.mail.recv().await else {
        panic!("no connection was opened");
    };
    accepted
}

/// "a device that grants no credit is behind: when none of what waits for it left for a minute,
/// its stream is closed `1001`, as a client's that reads nothing is" (S6)
#[tokio::test(start_paused = true)]
async fn a_device_that_takes_nothing_for_a_minute_is_let_go() {
    let mut peer = served(true).await;
    let mut accepted = connection(&mut peer).await;
    let started = Instant::now();
    accepted.lines.0.send(message(1 << 20)).await.unwrap();
    let closed = tokio::time::timeout(Duration::from_secs(3600), peer.closed()).await;
    let (sent, code, reason) = closed.expect("the stream went on with what waits for it");
    assert_eq!((code, reason.as_str()), (1001, "too far behind"));
    assert!(sent > 256 * 1024, "its first credit was sent: {sent}");
    assert_eq!(started.elapsed().as_secs(), 60);
}

/// "no more than 64 MiB wait for one device" (S6)
#[tokio::test(start_paused = true)]
async fn a_device_too_far_behind_is_let_go_at_once() {
    let mut peer = served(true).await;
    let mut accepted = connection(&mut peer).await;
    let started = Instant::now();
    let line = message(16 << 20);
    let said = tokio::spawn(async move {
        // Its sending ends with the stream; six of them pass the bound.
        for _ in 0..8 {
            if accepted.lines.0.send(line.clone()).await.is_err() {
                return;
            }
        }
        std::future::pending::<()>().await;
    });
    let closed = tokio::time::timeout(Duration::from_secs(3600), peer.closed()).await;
    let (_, code, reason) = closed.expect("the stream went on with what waits for it");
    assert_eq!((code, reason.as_str()), (1001, "too far behind"));
    assert!(started.elapsed() < Duration::from_secs(60));
    said.abort();
}
