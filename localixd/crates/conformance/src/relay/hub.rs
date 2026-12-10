//! The relay's one owner of its state (P2 holds in test code too: no lock): every socket's thread
//! and every ask of a case is a message to this thread, and each ask is answered on its own
//! channel. It keeps the account's machines as the relay does (docs/link.md, "The machine's
//! side"): one link a device, a newer one replacing the older (4409), and the spare each machine
//! holds; how a stream is routed to one is in [`streams`].

mod streams;

use super::{Closed, Dial, Received, Seen, Tamper, Way};
use serde_json::Value;
use std::collections::BTreeMap;
use std::sync::mpsc::{Receiver, SyncSender};

/// What a socket's thread is told to do.
pub(super) enum Command {
    Binary(Vec<u8>),
    Text(String),
    Close(u16, String),
    /// Read nothing, answer nothing, send nothing; keep the TCP connection open.
    Silent,
    /// Shut the TCP write side (a FIN) with no close frame.
    HalfClose,
    /// The other end of this socket's stream, from now on.
    Attach(Attached),
    Stop,
}

/// Where the frames a socket reads are carried: to a case's end of the stream, or to the socket
/// at its other end.
pub(super) enum Toward {
    Case(SyncSender<Received>),
    Socket(SyncSender<Command>),
}

impl Toward {
    /// Carries one frame, or the close, to the other end.
    pub(super) fn carry(&self, received: Received) {
        // An end already gone has nothing to hear; its own close tells its side.
        match self {
            Self::Case(browser) => {
                let _gone = browser.send(received);
            }
            Self::Socket(commands) => {
                let _gone = commands.send(match received {
                    Received::Frame(frame) => Command::Binary(frame),
                    Received::Closed(closed) => {
                        Command::Close(sendable(closed.code), closed.reason)
                    }
                });
            }
        }
    }
}

/// A code a close frame may carry: those that only say no frame came are sent as 1001.
fn sendable(code: u16) -> u16 {
    if matches!(code, 1005 | 1006 | 1015) {
        1001
    } else {
        code
    }
}

/// A socket's other end: where what it reads goes, which way that is, and the stream's number.
pub(super) struct Attached {
    pub(super) toward: Toward,
    pub(super) way: Way,
    pub(super) tamper: Option<Tamper>,
    pub(super) stream: usize,
}

/// What a case's stream end is made of.
pub(super) struct StreamParts {
    pub(super) stream: usize,
    pub(super) commands: SyncSender<Command>,
    pub(super) from_daemon: Receiver<Received>,
    pub(super) tamper: Option<Tamper>,
}

/// A socket admitted: its connection, the account its token names, the device its proof names.
pub(super) struct Admitted {
    pub(super) conn: u64,
    pub(super) account: String,
    pub(super) device: String,
    pub(super) commands: SyncSender<Command>,
}

/// What a case waits for.
#[derive(Debug, Clone, Copy)]
pub(super) enum Until {
    /// At least this many links admitted, ever.
    Dialled(usize),
    /// Exactly this many links open now.
    Open(usize),
}

/// Everything the hub hears.
pub(super) enum ToHub {
    Dialled(Dial),
    Linked {
        who: Admitted,
        hello: Value,
        dial: Dial,
    },
    Spare(Admitted),
    Claim {
        id: String,
        who: Admitted,
        reply: SyncSender<Option<Attached>>,
    },
    Connect {
        who: Admitted,
        to: String,
        reply: SyncSender<bool>,
    },
    Machines {
        account: String,
        reply: SyncSender<String>,
    },
    Gone(u64),
    Seen(Seen),
    Tamper(Option<Tamper>),
    Wait(Until, SyncSender<()>),
    Stream(Option<usize>, SyncSender<Result<StreamParts, String>>),
    Look(SyncSender<Look>),
    Silent,
    HalfClose,
    CloseLink(u16),
    Restart(u64),
    Stop,
}

/// What a case reads of the relay at once.
#[derive(Debug, Clone, Default)]
pub(super) struct Look {
    pub(super) dials: Vec<Dial>,
    pub(super) links: usize,
    pub(super) open: usize,
    pub(super) seen: Vec<Seen>,
}

/// A link admitted, in dial order.
struct Link {
    conn: u64,
    account: String,
    device: String,
    hello: Value,
    since: String,
    commands: SyncSender<Command>,
    open: bool,
}

/// The relay's state.
#[derive(Default)]
pub(super) struct Hub {
    look: Look,
    links: Vec<Link>,
    spares: BTreeMap<String, (u64, SyncSender<Command>)>,
    conns: BTreeMap<u64, SyncSender<Command>>,
    pending: BTreeMap<String, streams::Pending>,
    waiters: Vec<(Until, SyncSender<()>)>,
    tamper: Option<Tamper>,
    streams: usize,
}

impl Hub {
    /// Serves every message until the relay stops.
    pub(super) fn run(mut self, heard: &Receiver<ToHub>) {
        while let Ok(message) = heard.recv() {
            if !self.take(message) {
                break;
            }
        }
        for commands in self.conns.values() {
            // A socket already gone has nothing to stop.
            let _gone = commands.try_send(Command::Stop);
        }
    }

    /// One message; `false` once told to stop.
    fn take(&mut self, message: ToHub) -> bool {
        match message {
            ToHub::Dialled(dial) => self.look.dials.push(dial),
            ToHub::Linked { who, hello, dial } => {
                self.look.dials.push(dial);
                self.linked(who, hello);
            }
            ToHub::Spare(who) => self.spare(who),
            ToHub::Claim { id, who, reply } => self.claim(&id, who, &reply),
            ToHub::Connect { who, to, reply } => {
                let _left = reply.try_send(self.connect(who, &to));
            }
            ToHub::Machines { account, reply } => {
                let _left = reply.try_send(self.machines(&account));
            }
            ToHub::Gone(conn) => self.gone(conn),
            ToHub::Seen(seen) => self.look.seen.push(seen),
            ToHub::Tamper(tamper) => self.tamper = tamper,
            ToHub::Wait(until, reply) => {
                self.waiters.push((until, reply));
                self.wake();
            }
            ToHub::Stream(via, reply) => self.stream(via, reply),
            ToHub::Look(reply) => {
                self.look.links = self.links.len();
                self.look.open = self.open().count();
                let _left = reply.try_send(self.look.clone());
            }
            ToHub::Silent => self.tell(|| Command::Silent, false),
            ToHub::HalfClose => self.tell(|| Command::HalfClose, true),
            ToHub::CloseLink(code) => self.tell(|| Command::Close(code, String::new()), true),
            ToHub::Restart(in_ms) => {
                let said = serde_json::json!({ "restarting": { "inMs": in_ms } }).to_string();
                self.tell(|| Command::Text(said.clone()), true);
                self.tell(|| Command::Close(1012, "restarting".into()), true);
            }
            ToHub::Stop => return false,
        }
        true
    }

    /// A link up: an older open link of the same device closes 4409.
    fn linked(&mut self, who: Admitted, hello: Value) {
        self.conns.insert(who.conn, who.commands.clone());
        for older in self
            .links
            .iter_mut()
            .filter(|link| link.open && link.device == who.device)
        {
            older.open = false;
            let replaced = Command::Close(4409, "replaced".into());
            let _gone = older.commands.try_send(replaced);
        }
        let since = localixd_contracts::time::Timestamp::from_unix_millis(unix_millis())
            .map_or_else(String::new, |at| at.as_str().to_owned());
        self.links.push(Link {
            conn: who.conn,
            account: who.account,
            device: who.device,
            hello,
            since,
            commands: who.commands,
            open: true,
        });
        self.wake();
    }

    /// A machine's spare: one a device, a newer one closing the older (1000).
    fn spare(&mut self, who: Admitted) {
        self.conns.insert(who.conn, who.commands.clone());
        if let Some((_, older)) = self.spares.insert(who.device, (who.conn, who.commands)) {
            let _gone = older.try_send(Command::Close(1000, "a newer spare".into()));
        }
    }

    fn gone(&mut self, conn: u64) {
        self.conns.remove(&conn);
        for link in self.links.iter_mut().filter(|link| link.conn == conn) {
            link.open = false;
        }
        self.spares.retain(|_, (spare, _)| *spare != conn);
        self.pending
            .retain(|_, pending| pending.client_conn() != Some(conn));
        self.wake();
    }

    fn open(&self) -> impl Iterator<Item = &Link> {
        self.links.iter().filter(|link| link.open)
    }

    /// `command` to every socket, or to the open links only.
    fn tell(&self, command: impl Fn() -> Command, links_only: bool) {
        if links_only {
            for link in self.open() {
                let _gone = link.commands.try_send(command());
            }
        } else {
            for commands in self.conns.values() {
                let _gone = commands.try_send(command());
            }
        }
    }

    /// Answers every wait the links so far meet.
    fn wake(&mut self) {
        let (dialled, open) = (self.links.len(), self.open().count());
        self.waiters.retain(|(until, reply)| {
            let met = match until {
                Until::Dialled(n) => *n <= dialled,
                Until::Open(n) => *n == open,
            };
            if met {
                let _left = reply.try_send(());
            }
            !met
        });
    }
}

/// Now, in milliseconds since the Unix epoch.
fn unix_millis() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |since| {
            u64::try_from(since.as_millis()).unwrap_or(u64::MAX)
        })
}

/// A close no frame said: the socket went away (1006).
pub(super) fn lost() -> Received {
    Received::Closed(Closed {
        code: 1006,
        reason: String::new(),
    })
}
