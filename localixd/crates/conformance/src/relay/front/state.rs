//! What the front knows, behind one lock held for one step and never across an await: every dial
//! and how it went, the links admitted, every frame of a client's stream as it passed, the
//! nameplates the machines said, the case's tamper hook and lie, the logs a forking relay keeps
//! for each device, the device each token proved, and a handle on every socket open now. A
//! change wakes whoever waits for one ([`Front::changed`]).

use super::super::{Dial, Lie, Seen, Tamper};
use relay_memory::MemoryTrust;
use std::collections::BTreeMap;
use std::sync::Arc;
use tokio::sync::{Mutex, MutexGuard, Notify, mpsc};
use tokio_tungstenite::tungstenite::Message;

/// What a socket of the front is, by the path it dialled.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Kind {
    /// A machine's link.
    Link,
    /// A machine's end of a stream: a spare, or one it was asked to dial.
    Machine,
    /// A client's end of a stream: another device's connect, or a guest's pair or reach.
    Client,
    /// A page's enrolment.
    Enroll,
    /// Anything else the relay answers.
    Other,
}

impl Kind {
    /// The kind of the socket on `path` (under the relay's address).
    pub(crate) fn of(path: &str) -> Self {
        let path = path.split('?').next().unwrap_or_default();
        if path == "/v1/link" {
            Self::Link
        } else if path.starts_with("/v1/stream/") {
            Self::Machine
        } else if ["/v1/connect/", "/v1/pair/", "/v1/reach/"]
            .iter()
            .any(|prefix| path.starts_with(prefix))
        {
            Self::Client
        } else if path == "/v1/enroll" {
            Self::Enroll
        } else {
            Self::Other
        }
    }
}

/// What a case asks of an open socket.
#[derive(Debug)]
pub(crate) enum Cmd {
    /// Read nothing, answer nothing, send nothing; the TCP connection kept.
    Silent,
    /// Shut the write side of its TCP connection (a FIN), with no close frame.
    HalfClose,
    /// Close it with this code.
    Close(u16),
    /// `{"restarting":{"inMs":…}}`, then `1012`.
    Restart(u64),
    /// Send it this text frame (a log's tip a lying relay shows).
    Text(String),
    /// A frame its spliced partner read, for it to write (a relay that kept a removed device's
    /// stream: `Lie::KeepRemoved`).
    Spliced(Message),
}

/// One socket open now.
#[derive(Debug)]
pub(crate) struct Open {
    pub(crate) kind: Kind,
    /// The dial it is, an index of `dials`.
    pub(crate) dial: usize,
    /// A link the relay admitted (it told the log's tip).
    pub(crate) admitted: bool,
    pub(crate) tx: mpsc::Sender<Cmd>,
    /// The first frame a client sent, or a machine was carried: how the two ends of one stream
    /// are found ([`State::pair`]).
    pub(crate) first: Option<Vec<u8>>,
    /// The other end of its stream, once found.
    pub(crate) partner: Option<u64>,
    /// Its frames go straight to its partner, not through the relay: a stream paired while the
    /// relay keeps a removed device's sockets (`Lie::KeepRemoved`). The relay cuts both ends at
    /// once, and a frame it was carrying then would be lost to the end it kept, which a relay
    /// that never cut the stream would not do.
    pub(crate) direct: bool,
}

/// What the front knows.
#[derive(Default)]
pub(crate) struct State {
    pub(crate) dials: Vec<Dial>,
    /// The links admitted, ever.
    pub(crate) links: usize,
    pub(crate) seen: Vec<Seen>,
    /// Client streams numbered so far.
    pub(crate) streams: usize,
    /// The nameplates the machines said they hold, with the socket of the link that said each.
    pub(crate) pairings: Vec<(String, u64)>,
    pub(crate) tamper: Option<Tamper>,
    pub(crate) lie: Option<Lie>,
    /// A forking relay's logs, by account and device.
    pub(crate) forks: BTreeMap<(String, String), Vec<Vec<u8>>>,
    /// The log every device but the one named is shown (`Lie::Another`).
    pub(crate) another: Option<(Vec<Vec<u8>>, String)>,
    /// The account and device each bearer token proved, for a request that carries the token
    /// alone.
    pub(crate) tokens: BTreeMap<String, (String, String)>,
    pub(crate) open: BTreeMap<u64, Open>,
    /// The number of each stream a case opened itself, by the mark it dialled with.
    pub(crate) cases: BTreeMap<String, usize>,
    next_id: u64,
}

impl State {
    /// A new socket's id.
    pub(crate) fn id(&mut self) -> u64 {
        self.next_id += 1;
        self.next_id
    }

    /// The links open and admitted now.
    pub(crate) fn links_open(&self) -> usize {
        let admitted = |open: &&Open| open.kind == Kind::Link && open.admitted;
        self.open.values().filter(admitted).count()
    }

    /// The account and device of the open socket `id`, once both are known.
    pub(crate) fn who(&self, id: u64) -> Option<(String, String)> {
        let dial = self.dials.get(self.open.get(&id)?.dial)?;
        Some((dial.account.clone()?, dial.device.clone()?))
    }

    /// `id`'s first frame is `frame`: when it is a machine's end and a client sent the same
    /// first frame, or the other way round, the two are one stream's ends.
    pub(crate) fn pair(&mut self, id: u64, frame: &[u8]) {
        let Some(kind) = self.open.get(&id).map(|open| open.kind.clone()) else {
            return;
        };
        let other = match kind {
            Kind::Client => Kind::Machine,
            Kind::Machine => Kind::Client,
            Kind::Link | Kind::Enroll | Kind::Other => return,
        };
        let partner = self.open.iter().find_map(|(at, open)| {
            let same = open.first.as_deref() == Some(frame) && open.partner.is_none();
            (open.kind == other && same).then_some(*at)
        });
        // Decided once, as the two ends are found by the client's first frame, which went by the
        // relay: the machine says nothing before it, and the client nothing more until the
        // machine answers, so no frame by the relay is overtaken by one sent straight.
        let direct = partner.is_some() && self.lie == Some(Lie::KeepRemoved);
        if let Some(open) = self.open.get_mut(&id) {
            open.first = Some(frame.to_vec());
            open.partner = partner;
            open.direct = direct;
        }
        if let Some(partner) = partner.and_then(|at| self.open.get_mut(&at)) {
            partner.partner = Some(id);
            partner.direct = direct;
        }
    }
}

/// The front's shared part.
pub(crate) struct Front {
    state: Mutex<State>,
    pub(crate) changed: Notify,
    /// The relay's trust logs, read as they are.
    pub(crate) store: Arc<MemoryTrust>,
    /// The relay's own port.
    pub(crate) upstream: u16,
}

impl Front {
    pub(crate) fn new(store: Arc<MemoryTrust>, upstream: u16) -> Self {
        Self {
            state: Mutex::default(),
            changed: Notify::new(),
            store,
            upstream,
        }
    }

    /// The state, from a task.
    pub(crate) async fn state(&self) -> MutexGuard<'_, State> {
        self.state.lock().await
    }

    /// Waits until `check` finds what it looks for in the state, looked at again on each change.
    pub(crate) async fn until<T>(&self, mut check: impl FnMut(&State) -> Option<T>) -> T {
        loop {
            let changed = self.changed.notified();
            tokio::pin!(changed);
            // Registered before the look, so a change between the two still wakes it.
            changed.as_mut().enable();
            let found = check(&*self.state.lock().await);
            if let Some(found) = found {
                return found;
            }
            changed.await;
        }
    }

    /// Changes the state by `change` and wakes whoever waits: from a task.
    pub(crate) async fn change<T>(&self, change: impl FnOnce(&mut State) -> T) -> T {
        let out = change(&mut *self.state.lock().await);
        self.changed.notify_waiters();
        out
    }
}
