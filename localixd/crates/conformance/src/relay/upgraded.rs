//! One admitted socket's WebSocket, read and written by its own thread alone, told what to do by
//! the hub, pinged when quiet as the relay pings (docs/link.md, "Liveness"). What it reads of a
//! stream is seen, tampered with and carried to the stream's other end; a text frame on a stream
//! closes it 1003, as the relay closes one, and one on a link is told to the hub (a renewed
//! token, an enrolment's step).

use super::hub::{Attached, Command, ToHub, TrustCall, lost};
use super::{Closed, Received, Seen};
use std::io::ErrorKind;
use std::net::{Shutdown, TcpStream};
use std::sync::mpsc::{Receiver, RecvTimeoutError, SyncSender, TryRecvError};
use std::time::{Duration, Instant};
use tungstenite::protocol::WebSocket;
use tungstenite::protocol::frame::CloseFrame;
use tungstenite::{Error, Message};

/// The relay pings a socket quiet for this long.
const PING_AFTER: Duration = Duration::from_secs(15);

/// How a socket behaves, as a case set it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Mode {
    /// Read, written and pinged.
    Open,
    /// Read nothing, answer nothing, send nothing; the TCP connection kept.
    Silent,
    /// Its write side shut (a FIN): read, never written.
    HalfClosed,
}

/// An upgraded socket and what it carries.
pub(super) struct Upgraded<'a> {
    ws: WebSocket<TcpStream>,
    conn: u64,
    hub: &'a SyncSender<ToHub>,
    attached: Option<Attached>,
    /// A stream's socket (binary frames only), not a link.
    stream: bool,
    /// What came before the stream's other end was joined.
    early: Vec<Vec<u8>>,
    /// Frames carried so far, the tamper's index.
    carried: usize,
    mode: Mode,
    closed_told: bool,
    last: Instant,
}

impl<'a> Upgraded<'a> {
    pub(super) fn new(
        ws: WebSocket<TcpStream>,
        (conn, hub): (u64, &'a SyncSender<ToHub>),
        attached: Option<Attached>,
        stream: bool,
    ) -> Self {
        Self {
            ws,
            conn,
            hub,
            attached,
            stream,
            early: Vec::new(),
            carried: 0,
            mode: Mode::Open,
            closed_told: false,
            last: Instant::now(),
        }
    }

    pub(super) fn run(mut self, told: &Receiver<Command>) {
        loop {
            loop {
                match told.try_recv() {
                    Ok(Command::Stop) | Err(TryRecvError::Disconnected) => return,
                    Ok(command) => self.obey(command),
                    Err(TryRecvError::Empty) => break,
                }
            }
            if self.mode == Mode::Silent {
                // Nothing read, nothing answered: only a stop ends it, and the socket with it.
                match told.recv_timeout(Duration::from_secs(1)) {
                    Ok(Command::Stop) | Err(RecvTimeoutError::Disconnected) => return,
                    Ok(_) | Err(RecvTimeoutError::Timeout) => continue,
                }
            }
            if !self.read_once() {
                return;
            }
            if self.last.elapsed() >= PING_AFTER {
                self.write(Message::Ping(Vec::new().into()));
            }
            if self.mode == Mode::Open {
                // Pongs and close answers go out here; a socket gone is found by the next read.
                let _later = self.ws.flush();
            }
        }
    }

    fn obey(&mut self, command: Command) {
        match command {
            Command::Binary(frame) => self.write(Message::Binary(frame.into())),
            Command::Text(text) => self.write(Message::Text(text.into())),
            Command::Close(code, reason) => self.close(code, reason),
            Command::Silent => self.mode = Mode::Silent,
            Command::HalfClose => {
                self.mode = Mode::HalfClosed;
                let _gone = self.ws.get_ref().shutdown(Shutdown::Write);
            }
            Command::Attach(attached) => {
                self.attached = Some(attached);
                for frame in std::mem::take(&mut self.early) {
                    self.carry(frame);
                }
            }
            Command::Stop => {}
        }
    }

    fn close(&mut self, code: u16, reason: String) {
        let frame = CloseFrame {
            code: code.into(),
            reason: reason.into(),
        };
        // A socket gone is found by the next read.
        let _gone = self.ws.close(Some(frame));
    }

    fn write(&mut self, message: Message) {
        if self.mode == Mode::Open {
            self.last = Instant::now();
            // A socket gone is found by the next read.
            let _gone = self.ws.send(message);
        }
    }

    /// One read; `false` once the socket is over.
    fn read_once(&mut self) -> bool {
        match self.ws.read() {
            Ok(Message::Binary(frame)) => {
                self.last = Instant::now();
                self.carry(frame.to_vec());
            }
            Ok(Message::Close(frame)) => {
                self.last = Instant::now();
                let closed = frame.map_or(
                    Closed {
                        code: 1005,
                        reason: String::new(),
                    },
                    |frame| Closed {
                        code: frame.code.into(),
                        reason: frame.reason.to_string(),
                    },
                );
                self.tell(Received::Closed(closed));
            }
            Ok(Message::Text(_)) if self.stream => {
                let text = Closed {
                    code: 1003,
                    reason: "a stream carries binary frames only".into(),
                };
                self.close(text.code, text.reason.clone());
                self.tell(Received::Closed(text));
            }
            Ok(Message::Text(text)) => {
                self.last = Instant::now();
                let said = TrustCall::Said {
                    conn: self.conn,
                    text: text.to_string(),
                };
                let _stopped = self.hub.send(ToHub::Trust(said));
            }
            Ok(Message::Ping(_) | Message::Pong(_) | Message::Frame(_)) => {
                self.last = Instant::now();
            }
            Err(Error::Io(error))
                if matches!(error.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {}
            Err(_) => {
                self.tell(lost());
                return false;
            }
        }
        true
    }

    /// A frame read toward the stream's other end: seen, tampered with, carried.
    fn carry(&mut self, frame: Vec<u8>) {
        let Some(attached) = &self.attached else {
            self.early.push(frame);
            return;
        };
        let _gone = self.hub.send(ToHub::Seen(Seen {
            stream: attached.stream,
            way: attached.way,
            frame: frame.clone(),
        }));
        let index = self.carried;
        self.carried += 1;
        let out = match &attached.tamper {
            Some(tamper) => tamper(attached.way, index, &frame),
            None => vec![frame],
        };
        for frame in out {
            attached.toward.carry(Received::Frame(frame));
        }
    }

    /// The other end hears how the stream closed, once.
    fn tell(&mut self, closed: Received) {
        if self.closed_told {
            return;
        }
        self.closed_told = true;
        if let Some(attached) = &self.attached {
            attached.toward.carry(closed);
        }
    }
}
