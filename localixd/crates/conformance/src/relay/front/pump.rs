//! One socket's frames through the front, both ways, until either side ends it. Every frame goes
//! on unchanged unless a case said otherwise: a client's stream is kept frame by frame (`seen`) and
//! passes the tamper hook; text frames are read for what they tell ([`super::said`]); and the case's
//! commands make the socket silent, half-closed, closed or restarting. Under `Lie::KeepRemoved`, a
//! stream is joined end to end here once its two ends are found (direct): its frames and its ends'
//! closes go straight between them, and the relay's cut of a removed device never reaches either,
//! so the machine has to end it itself.

use super::super::{Lie, Tamper, Way};
use super::said;
use super::socket::seen;
use super::{Cmd, Front, Kind};
use futures::{SinkExt as _, StreamExt as _};
use std::sync::Arc;
use tokio::io::AsyncWriteExt as _;
use tokio::net::TcpStream;
use tokio::sync::{mpsc, watch};
use tokio_tungstenite::WebSocketStream;
use tokio_tungstenite::tungstenite::protocol::CloseFrame;
use tokio_tungstenite::tungstenite::{Error, Message};

type Ws = WebSocketStream<TcpStream>;

/// What woke the pump.
enum Event {
    Cmd(Option<Cmd>),
    Down(Option<Result<Message, Error>>),
    Up(Option<Result<Message, Error>>),
    Stop,
}

/// Whether the pump goes on.
enum Next {
    Go,
    End,
}

/// Where a frame from this pump's end goes: the relay, the partner's queue, or nowhere (a spliced
/// or direct stream whose partner is gone).
enum Toward {
    Relay,
    Partner(mpsc::Sender<Cmd>),
    Gone,
}

/// One socket's pump.
pub(crate) struct Pump {
    pub(super) front: Arc<Front>,
    pub(super) id: u64,
    pub(super) kind: Kind,
    /// A client stream's number.
    pub(super) number: Option<usize>,
    pub(super) down: Ws,
    /// The relay's side, until the relay ends it (a spliced stream has none).
    pub(super) up: Option<Ws>,
    rx: mpsc::Receiver<Cmd>,
    stop: watch::Receiver<bool>,
    tamper: Option<Tamper>,
    /// The token it was admitted by.
    pub(super) token: Option<String>,
    /// Frames carried each way, the tamper's index: to the daemon, to the client.
    counts: [usize; 2],
    pub(super) carried: bool,
    silent: bool,
    half: bool,
}

impl Pump {
    pub(crate) fn new(
        front: Arc<Front>,
        (id, kind, number): (u64, Kind, Option<usize>),
        (down, up): (Ws, Ws),
        (rx, stop): (mpsc::Receiver<Cmd>, watch::Receiver<bool>),
    ) -> Self {
        Self {
            front,
            id,
            kind,
            number,
            down,
            up: Some(up),
            rx,
            stop,
            tamper: None,
            token: None,
            counts: [0, 0],
            carried: false,
            silent: false,
            half: false,
        }
    }

    /// With the tamper hook of streams opened now, and the token the socket came with.
    pub(crate) fn with(mut self, tamper: Option<Tamper>, token: Option<String>) -> Self {
        self.tamper = tamper;
        self.token = token;
        self
    }

    /// Carries frames until the socket ends.
    pub(crate) async fn run(mut self) {
        loop {
            let event = self.next().await;
            let next = match event {
                Event::Stop | Event::Cmd(None) => Next::End,
                Event::Cmd(Some(cmd)) => self.obey(cmd).await,
                Event::Down(read) => self.heard_down(read).await,
                Event::Up(read) => self.heard_up(read).await,
            };
            if matches!(next, Next::End) {
                break;
            }
        }
        if let Some(mut up) = self.up.take() {
            let _closed = up.close(None).await;
        }
    }

    async fn next(&mut self) -> Event {
        if self.silent {
            return tokio::select! {
                _ = self.stop.changed() => Event::Stop,
                cmd = self.rx.recv() => Event::Cmd(cmd),
            };
        }
        let up = &mut self.up;
        let up = async {
            match up.as_mut() {
                Some(up) => up.next().await,
                None => std::future::pending().await,
            }
        };
        tokio::select! {
            _ = self.stop.changed() => Event::Stop,
            cmd = self.rx.recv() => Event::Cmd(cmd),
            read = self.down.next() => Event::Down(read),
            read = up => Event::Up(read),
        }
    }

    /// Sends `message` toward the daemon or page, unless its write side is shut.
    pub(super) async fn toward_down(&mut self, message: Message) -> bool {
        self.half || self.down.send(message).await.is_ok()
    }

    async fn toward_up(&mut self, message: Message) {
        if let Some(up) = self.up.as_mut()
            && up.send(message).await.is_err()
        {
            self.up = None;
        }
    }

    /// Closes the daemon's or page's side with `code`.
    pub(super) async fn close_down(&mut self, code: u16, reason: &str) {
        let frame = CloseFrame {
            code: code.into(),
            reason: reason.to_owned().into(),
        };
        let _closed = self.toward_down(Message::Close(Some(frame))).await;
    }

    async fn obey(&mut self, cmd: Cmd) -> Next {
        match cmd {
            Cmd::Silent => self.silent = true,
            Cmd::HalfClose => {
                self.half = true;
                let _shut = self.down.get_mut().shutdown().await;
            }
            Cmd::Close(code) => {
                self.close_down(code, "").await;
                return Next::End;
            }
            Cmd::Restart(in_ms) => {
                let said = serde_json::json!({ "restarting": { "inMs": in_ms } });
                let _told = self.toward_down(Message::text(said.to_string())).await;
                self.close_down(1012, "restarting").await;
                return Next::End;
            }
            Cmd::Text(text) => {
                let _told = self.toward_down(Message::text(text)).await;
            }
            Cmd::Spliced(Message::Binary(frame)) => {
                // Through what the front does to every frame of a client's stream: kept as seen,
                // then the tamper hook (a held answer).
                let way = if self.kind == Kind::Client {
                    Way::ToBrowser
                } else {
                    Way::ToDaemon
                };
                for frame in self.passed(way, &frame).await {
                    if !self.toward_down(Message::binary(frame)).await {
                        return Next::End;
                    }
                }
            }
            Cmd::Spliced(message) => {
                let closing = matches!(message, Message::Close(_));
                if !self.toward_down(message).await || closing {
                    return Next::End;
                }
            }
        }
        Next::Go
    }

    /// A frame from the daemon or the page, toward the relay.
    async fn heard_down(&mut self, read: Option<Result<Message, Error>>) -> Next {
        let Some(Ok(message)) = read else {
            self.unsplice(None).await;
            return Next::End;
        };
        match message {
            Message::Text(text) => {
                said::from_down(self, &text).await;
                self.toward_up(Message::Text(text)).await;
            }
            Message::Binary(frame) => {
                let frames = self.passed(Way::ToDaemon, &frame).await;
                for frame in frames {
                    self.toward_partner_or_up(frame).await;
                }
            }
            Message::Close(frame) => {
                self.toward_up(Message::Close(frame.clone())).await;
                self.unsplice(frame).await;
                return Next::End;
            }
            other @ (Message::Ping(_) | Message::Pong(_) | Message::Frame(_)) => {
                self.toward_up(other).await;
            }
        }
        Next::Go
    }

    /// A frame from the relay, toward the daemon or the page.
    async fn heard_up(&mut self, read: Option<Result<Message, Error>>) -> Next {
        let Some(Ok(message)) = read else {
            self.up = None;
            return self.cut(None).await;
        };
        match message {
            Message::Text(text) => match said::from_up(self, &text).await {
                Some(text) => {
                    let _told = self.toward_down(Message::text(text)).await;
                }
                None => return Next::End,
            },
            Message::Binary(frame) => {
                if self.kind == Kind::Machine && !self.carried {
                    self.front.change(|state| state.pair(self.id, &frame)).await;
                }
                self.carried = true;
                for frame in self.passed(Way::ToBrowser, &frame).await {
                    let _carried = self.toward_down(Message::binary(frame)).await;
                }
            }
            Message::Close(frame) => {
                self.up = None;
                return self.cut(frame).await;
            }
            other @ (Message::Ping(_) | Message::Pong(_) | Message::Frame(_)) => {
                let _carried = self.toward_down(other).await;
            }
        }
        Next::Go
    }

    /// The relay ended the socket with `frame`: kept as the dial's close when nothing was carried,
    /// then passed on; or, a direct stream's, or a removed device's stream under
    /// `Lie::KeepRemoved`, kept joined.
    async fn cut(&mut self, frame: Option<CloseFrame>) -> Next {
        let code = frame.as_ref().map_or(1006, |frame| u16::from(frame.code));
        let (id, carried) = (self.id, self.carried);
        let keep = self
            .front
            .change(|state| {
                let dial = state.open.get(&id).map(|open| open.dial);
                if let Some(dial) = dial.and_then(|dial| state.dials.get_mut(dial))
                    && !carried
                    && dial.closed.is_none()
                {
                    dial.closed = Some(code);
                }
                let open = state.open.get(&id);
                let partner = open.and_then(|open| open.partner);
                let direct = open.is_some_and(|open| open.direct);
                let kept = state.lie == Some(Lie::KeepRemoved) && [1000, 4410].contains(&code);
                partner.is_some() && (direct || kept)
            })
            .await;
        if keep {
            return Next::Go;
        }
        let _passed = self.toward_down(Message::Close(frame)).await;
        Next::End
    }

    /// A client stream's frame going `way`: kept as seen, then through the tamper hook (which may
    /// hold it: it runs off the runtime's own threads).
    async fn passed(&mut self, way: Way, frame: &[u8]) -> Vec<Vec<u8>> {
        let Some(number) = self.number else {
            return vec![frame.to_vec()];
        };
        if way == Way::ToDaemon && !self.carried {
            self.front.change(|state| state.pair(self.id, frame)).await;
        }
        self.carried = true;
        let kept = seen(number, way, frame);
        self.front.change(|state| state.seen.push(kept)).await;
        let index = usize::from(way == Way::ToBrowser);
        let at = self.counts[index];
        self.counts[index] += 1;
        match &self.tamper {
            Some(tamper) => tokio::task::block_in_place(|| tamper(way, at, frame)),
            None => vec![frame.to_vec()],
        }
    }

    /// A frame toward the relay, or straight to the partner once direct or spliced: waited for
    /// when the partner's queue is full, never dropped, since a stream missing one frame is a
    /// broken stream to the end that opens it.
    async fn toward_partner_or_up(&mut self, frame: Vec<u8>) {
        match self.toward().await {
            Toward::Relay => self.toward_up(Message::binary(frame)).await,
            Toward::Partner(tx) => {
                let _passed = tx.send(Cmd::Spliced(Message::binary(frame))).await;
            }
            Toward::Gone => {}
        }
    }

    /// Where a frame from this end goes now.
    async fn toward(&self) -> Toward {
        let state = self.front.state().await;
        let open = state.open.get(&self.id);
        if self.up.is_some() && !open.is_some_and(|open| open.direct) {
            return Toward::Relay;
        }
        let partner = open.and_then(|open| open.partner);
        partner
            .and_then(|at| state.open.get(&at))
            .map_or(Toward::Gone, |open| Toward::Partner(open.tx.clone()))
    }

    /// The daemon's or page's side ended with `frame` (none when it went without one): a direct
    /// or spliced partner is closed with the same code and reason, after the frames before it, as
    /// a relay passes a stream's close on.
    async fn unsplice(&mut self, frame: Option<CloseFrame>) {
        if let Toward::Partner(tx) = self.toward().await {
            let _told = tx.send(Cmd::Spliced(Message::Close(frame))).await;
        }
    }
}
