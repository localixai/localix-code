//! One connection to localixd's shared `serve` for every terminal of the app shown over it: its
//! Unix socket's WebSocket (`ws.rs`), greeted with `initialize`, then requests by id and the
//! terminals' notifications handed to the terminal each names. A writer thread takes what is
//! sent from a bounded queue, so a daemon that reads nothing never holds the window's thread; a
//! reader thread reads every message and answers pings.
//!
//! The connection is made at its first use. When no `serve` answers, the starter given makes one
//! run (the app's localixd started as `acp` with nothing to say, which starts a `serve` in the
//! background and leaves it). When the connection ends (the daemon restarted, or was updated),
//! the reader connects again at once and attaches every terminal still shown: one the daemon no
//! longer has is told it is lost, never left waiting. The person's settings are read again then
//! too, while something hears them (`prefs.rs`), and the project the window shows held again
//! (`projects.rs`).

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{Receiver, SyncSender, TrySendError, sync_channel};
use std::sync::{Arc, Mutex, Weak};
use std::time::Duration;

use serde::Serialize;
use serde_json::Value;

use super::prefs::PrefsHearer;
use super::wire::{
    self, Incoming, Refused, TerminalsExitedNotification, TerminalsFrameNotification,
};
use super::ws;
use crate::lock;

/// What makes a `serve` run when none answers on the socket; its error says why it could not.
pub type Starter = Arc<dyn Fn() -> Result<(), String> + Send + Sync>;

/// How long a request waits for its answer.
pub(in crate::terminal) const ANSWER_MOST: Duration = Duration::from_secs(10);
/// How long a git read waits: localixd gives git ten seconds, and a little to answer.
pub(super) const GIT_READ_MOST: Duration = Duration::from_secs(15);
/// How long a git change waits: a commit's hooks or a pull may take two minutes in localixd.
pub(super) const GIT_CHANGE_MOST: Duration = Duration::from_secs(130);
/// The messages that wait for the daemon to read them: more than a person types at once.
const WAITING: usize = 256;

/// What a terminal shown over the connection hears.
pub(crate) trait Listener: Send + Sync {
    fn frame(&self, frame: &TerminalsFrameNotification);
    fn exited(&self, exited: &TerminalsExitedNotification);
    /// What else its program or its shell told (`told.rs`).
    fn told(&self, told: &super::told::Told);
    /// The daemon no longer has it (it restarted), or cannot be reached.
    fn lost(&self, why: &str);
}

/// The client, shared: cloning it shares its connection.
#[derive(Clone)]
pub struct Client {
    inner: Arc<Inner>,
}

struct Inner {
    socket: PathBuf,
    start: Starter,
    /// The connection in use; none before the first and after one ended.
    link: Mutex<Option<Link>>,
    /// The number the next connection is known by.
    eras: AtomicU64,
    /// Held while a connection is made, so two callers never make two.
    connecting: Mutex<()>,
    next: AtomicU64,
    waiting: Mutex<BTreeMap<u64, SyncSender<Result<Value, Refused>>>>,
    heard: Mutex<BTreeMap<String, Weak<dyn Listener>>>,
    /// What hears the person's settings; none until the app asks for them.
    prefs: Mutex<Option<PrefsHearer>>,
    /// The person's projects: who hears them, and the one the window holds (`projects.rs`).
    pub(super) projects: super::projects::Held,
    /// The roots followed and their hearers (`files_watch.rs`).
    followed: super::files_watch::Followed,
}

/// A connection: its number, and its writer's queue.
struct Link {
    era: u64,
    to: SyncSender<Out>,
}

/// What the writer sends.
enum Out {
    Text(String),
    Pong(Vec<u8>),
}

impl Client {
    /// A client of the `serve` listening on `socket`; `start` makes one run when none answers.
    #[must_use]
    pub fn new(socket: PathBuf, start: Starter) -> Self {
        let inner = Inner {
            socket,
            start,
            link: Mutex::default(),
            eras: AtomicU64::new(1),
            connecting: Mutex::default(),
            next: AtomicU64::new(1),
            waiting: Mutex::default(),
            heard: Mutex::default(),
            prefs: Mutex::default(),
            projects: super::projects::Held::default(),
            followed: super::files_watch::Followed::default(),
        };
        Self {
            inner: Arc::new(inner),
        }
    }

    /// What the client knows of the person's projects (`projects.rs`).
    pub(super) fn projects_held(&self) -> &super::projects::Held {
        &self.inner.projects
    }

    /// The roots followed (`files_watch.rs`).
    pub(super) fn followed(&self) -> &super::files_watch::Followed {
        &self.inner.followed
    }

    /// Request `method` and wait for its answer.
    pub(in crate::terminal) fn call(
        &self,
        method: &str,
        params: &impl Serialize,
    ) -> Result<Value, String> {
        self.ask(method, params, ANSWER_MOST)
    }

    /// Request `method` and wait for its answer `within` at most: what a view must show at once
    /// (a copy's text, a find's count, a link) is asked so, never held longer than that.
    pub(in crate::terminal) fn ask(
        &self,
        method: &str,
        params: &impl Serialize,
        within: Duration,
    ) -> Result<Value, String> {
        self.refusable(method, params, within)
            .map_err(|refused| refused.message)
    }

    /// Request `method` and wait for its answer `within` at most, an error as the daemon
    /// answered it: what a caller tells apart by its code or its reason.
    pub(in crate::terminal) fn refusable(
        &self,
        method: &str,
        params: &impl Serialize,
        within: Duration,
    ) -> Result<Value, Refused> {
        let id = self.inner.next.fetch_add(1, Ordering::Relaxed);
        let line = wire::request(id, method, params).ok_or("a request that is no JSON")?;
        let (answer, answered) = sync_channel(1);
        lock(&self.inner.waiting).insert(id, answer);
        let sent = self.send(line).map_err(Refused::from);
        let said = sent.and_then(|()| {
            (answered.recv_timeout(within))
                .map_err(|why| Refused::from(format!("localixd did not answer {method}: {why}")))?
        });
        lock(&self.inner.waiting).remove(&id);
        said
    }

    /// Request `method` without waiting: an error the daemon answers is logged.
    pub(in crate::terminal) fn tell(&self, method: &str, params: &impl Serialize) {
        let id = self.inner.next.fetch_add(1, Ordering::Relaxed);
        let sent = (wire::request(id, method, params).ok_or_else(|| "no JSON".to_owned()))
            .and_then(|line| self.send(line));
        if let Err(why) = sent {
            log::warn!("{method} was not sent to localixd: {why}");
        }
    }

    /// `listener` hears terminal `id`'s notifications for as long as it lives.
    pub(in crate::terminal) fn listen(&self, id: &str, listener: Weak<dyn Listener>) {
        lock(&self.inner.heard).insert(id.to_owned(), listener);
    }

    pub(in crate::terminal) fn forget(&self, id: &str) {
        lock(&self.inner.heard).remove(id);
    }

    /// `hearer` hears the person's settings from now on, in place of any before it.
    pub(super) fn hear_prefs_by(&self, hearer: PrefsHearer) {
        *lock(&self.inner.prefs) = Some(hearer);
    }

    fn send(&self, line: String) -> Result<(), String> {
        let to = self.inner.connected()?;
        match to.try_send(Out::Text(line)) {
            Ok(()) => Ok(()),
            Err(TrySendError::Full(_)) => Err("localixd reads nothing: its queue is full".into()),
            Err(TrySendError::Disconnected(_)) => Err("the connection to localixd ended".into()),
        }
    }
}

impl Inner {
    /// The connection in use, made now when there is none.
    fn connected(self: &Arc<Self>) -> Result<SyncSender<Out>, String> {
        let now = || lock(&self.link).as_ref().map(|link| link.to.clone());
        if let Some(to) = now() {
            return Ok(to);
        }
        let _connecting = lock(&self.connecting);
        if let Some(to) = now() {
            return Ok(to);
        }
        let (reader, writer) = match ws::connect(&self.socket) {
            Ok(ends) => ends,
            Err(_) => {
                (self.start)()?;
                ws::connect(&self.socket).map_err(|why| format!("localixd's socket: {why}"))?
            }
        };
        let (to, queue) = sync_channel(WAITING);
        spawn("localixd-write", move || write(writer, &queue))?;
        let era = self.eras.fetch_add(1, Ordering::Relaxed);
        let weak = Arc::downgrade(self);
        spawn("localixd-read", move || read(reader, &weak, era))?;
        let id = self.next.fetch_add(1, Ordering::Relaxed);
        let line = wire::request(id, wire::INITIALIZE, &wire::greeting()).ok_or("no JSON")?;
        let (answer, answered) = sync_channel(1);
        lock(&self.waiting).insert(id, answer);
        let sent = to.try_send(Out::Text(line)).map_err(|why| why.to_string());
        let said = sent.and_then(|()| {
            answered
                .recv_timeout(ANSWER_MOST)
                .map_err(|w| w.to_string())
        });
        lock(&self.waiting).remove(&id);
        let greeted = said.and_then(|said| said.map_err(|refused| refused.message))?;
        if let Some(problem) = wire::greeted(&greeted) {
            return Err(problem);
        }
        *lock(&self.link) = Some(Link {
            era,
            to: to.clone(),
        });
        Ok(to)
    }

    /// One message handed to whoever waits for it or listens.
    fn heard(&self, incoming: Incoming) {
        let to = |id: &str| lock(&self.heard).get(id).and_then(Weak::upgrade);
        match incoming {
            Incoming::Answer { id, said } => {
                let waits = lock(&self.waiting).remove(&id);
                match (waits, said) {
                    (Some(waits), said) => drop(waits.try_send(said)),
                    (None, Err(why)) => {
                        log::warn!("localixd refused a terminal's input: {}", why.message);
                    }
                    (None, Ok(_)) => {}
                }
            }
            Incoming::Frame(frame) => {
                if let Some(listener) = to(&frame.terminal_id) {
                    listener.frame(&frame);
                }
            }
            Incoming::Exited(exited) => {
                if let Some(listener) = to(&exited.terminal_id) {
                    listener.exited(&exited);
                }
            }
            Incoming::Told { terminal, told } => {
                if let Some(listener) = to(&terminal) {
                    listener.told(&told);
                }
            }
            Incoming::Prefs(changed) => {
                // Cloned out: the hearer runs with no guard held.
                let hearer = lock(&self.prefs).clone();
                if let Some(hearer) = hearer {
                    hearer(&changed.prefs.extra);
                }
            }
            Incoming::Projects(changed) => self.projects.told(&changed),
            Incoming::Files(changed) => self.followed.told(&changed),
            Incoming::Other => {}
        }
    }

    /// Connection `era` ended. Were it the one in use, every request waiting is failed, then a
    /// new one is made, each terminal still shown attached to it again and the person's settings
    /// read again for what hears them: a change made while it was away is not missed.
    fn ended(self: &Arc<Self>, era: u64) {
        {
            let mut link = lock(&self.link);
            if link.as_ref().is_none_or(|link| link.era != era) {
                return;
            }
            *link = None;
        }
        let waiting = std::mem::take(&mut *lock(&self.waiting));
        for (_, waits) in waiting {
            drop(waits.try_send(Err(Refused::from("the connection to localixd ended"))));
        }
        let shown: Vec<(String, Arc<dyn Listener>)> = (lock(&self.heard).iter())
            .filter_map(|(id, listener)| Some((id.clone(), listener.upgrade()?)))
            .collect();
        let hearer = lock(&self.prefs).clone();
        let client = Client {
            inner: Arc::clone(self),
        };
        let followed = client.files_followed();
        if shown.is_empty() && hearer.is_none() && !client.projects_wanted() && !followed {
            return;
        }
        for (id, listener) in shown {
            let attached = client.call(wire::ATTACH, &super::params::attach(&id));
            if let Err(why) = attached {
                lock(&self.heard).remove(&id);
                listener.lost(&why);
            }
        }
        if let Some(hearer) = hearer {
            match client.prefs() {
                Ok(prefs) => hearer(&prefs),
                // The last settings read stay what the app holds until one is reached again.
                Err(why) => log::warn!("localixd's settings were not read again: {why}"),
            }
        }
        client.projects_again();
        client.files_again();
    }
}

fn spawn(name: &str, work: impl FnOnce() + Send + 'static) -> Result<(), String> {
    (std::thread::Builder::new()
        .name(name.to_owned())
        .spawn(work))
    .map(drop)
    .map_err(|why| format!("no thread for localixd's connection: {why}"))
}

/// The writer: what is queued, in order, until the queue's senders are gone or a write fails.
fn write(mut writer: ws::Writer, queue: &Receiver<Out>) {
    for out in queue {
        let written = match out {
            Out::Text(text) => writer.text(&text),
            Out::Pong(payload) => writer.pong(&payload),
        };
        if written.is_err() {
            break;
        }
    }
    writer.close();
}

/// The reader of connection `era`: every message until it ends, then the client told it ended.
/// It holds the client weakly, so a client let go of ends its connection.
fn read(mut reader: ws::Reader, inner: &Weak<Inner>, era: u64) {
    loop {
        let heard = reader.next();
        let Some(inner) = inner.upgrade() else {
            return;
        };
        match heard {
            ws::Heard::Text(text) => inner.heard(wire::read(&text)),
            ws::Heard::Ping(payload) => {
                let to = lock(&inner.link).as_ref().map(|link| link.to.clone());
                if let Some(to) = to {
                    drop(to.try_send(Out::Pong(payload)));
                }
            }
            ws::Heard::Closed => return inner.ended(era),
        }
    }
}

#[cfg(test)]
#[path = "client_tests.rs"]
mod tests;
