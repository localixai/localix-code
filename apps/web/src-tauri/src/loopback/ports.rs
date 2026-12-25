//! The ports of this device's loopback a window of the app listens on: each connection taken is
//! handed to the window's page, which answers it. A port of another computer is seen so on a phone
//! (TERM-165), carried by the page inside the encrypted stream it already has (localixd
//! `docs/channels.md`, "Ports") and listened for on the computer's own number where that is free here,
//! so a page keeps its address, its origin and the sockets it opens by them; and so is a film of a
//! computer, which the device's own player asks for (TERM-174).
//!
//! Each connection is read by a thread of its own, and only while less than [`WINDOW`] of what it
//! gave waits unsent, so a page that sends much never fills the app's memory. A port is listened on
//! only while the page asks for it: other apps of the device can reach a loopback port too. The ports
//! of a window that closed go with it ([`Ports::forget`]).

use std::collections::BTreeMap;
use std::io::{self, Read as _, Write as _};
use std::net::{Ipv4Addr, Shutdown, SocketAddr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::thread::{self, JoinHandle};
use std::time::Duration;

/// How much of what a connection gave may wait for the page to send on.
pub(crate) const WINDOW: usize = 262_144;
/// The most read from a connection at once.
const CHUNK: usize = 16_384;
/// How many connections stand at once: under the channels one stream may hold.
const MOST: usize = 96;
/// How long a connection may refuse to take what the computer sent it.
const WRITE_WITHIN: Duration = Duration::from_secs(30);

/// How long to wait after the system refused to hand a connection over.
const REFUSED_FOR: Duration = Duration::from_millis(100);

/// What a listened port tells of one of its connections.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Heard {
    /// The device's browser or player connected.
    Opened,
    /// Bytes it sent.
    Read(Vec<u8>),
    /// It sends no more.
    Ended,
    /// It is gone.
    Gone,
}

/// Who hears of the connections of one port, each by its number.
pub(crate) type Tell = Arc<dyn Fn(u32, Heard) + Send + Sync>;

/// A lock whose holder panicked still holds what it held.
fn held<T>(lock: &Mutex<T>) -> MutexGuard<'_, T> {
    lock.lock().unwrap_or_else(PoisonError::into_inner)
}

struct Conn {
    stream: TcpStream,
    /// What it gave and the page has not sent on.
    unsent: Mutex<usize>,
    room: Condvar,
    gone: AtomicBool,
}

impl Conn {
    /// Ends it both ways, its reader waiting for room included.
    fn shut(&self) {
        {
            // Under the lock its reader waits with, so the word is never said between its look
            // and its wait.
            let _reader = held(&self.unsent);
            self.gone.store(true, Ordering::SeqCst);
        }
        // One already closed by its other end has nothing left to shut.
        drop(self.stream.shutdown(Shutdown::Both));
        self.room.notify_all();
    }

    /// Waits until the page took enough; false once the connection is gone.
    fn waits_for_room(&self) -> bool {
        let mut unsent = held(&self.unsent);
        while *unsent >= WINDOW && !self.gone.load(Ordering::SeqCst) {
            unsent = self
                .room
                .wait(unsent)
                .unwrap_or_else(PoisonError::into_inner);
        }
        !self.gone.load(Ordering::SeqCst)
    }
}

/// One port listened on.
struct Listening {
    address: SocketAddr,
    stopped: Arc<AtomicBool>,
    accepting: JoinHandle<()>,
    conns: Arc<Mutex<BTreeMap<u32, Arc<Conn>>>>,
}

impl Listening {
    /// Listens no more, its connections ended.
    fn end(self) {
        self.stopped.store(true, Ordering::SeqCst);
        // A connection of our own wakes the thread that waits for one.
        drop(TcpStream::connect(self.address));
        // It ends by returning: a panic there took nothing of ours with it.
        drop(self.accepting.join());
        for conn in held(&self.conns).values() {
            conn.shut();
        }
    }
}

/// A window's label and its page's own name for a port: two windows may name theirs alike.
type Key = (String, String);

/// The ports the app listens on for its windows' pages.
#[derive(Default)]
pub(crate) struct Ports {
    listening: Mutex<BTreeMap<Key, Listening>>,
    next: Arc<AtomicU32>,
}

impl Ports {
    /// None listened on.
    pub(crate) fn new() -> Self {
        Self::default()
    }

    /// Listens for `port` as `key` of `window`, on the same number here or, where that is
    /// taken, on one the system gives; the number listened on. A key already listened for starts
    /// over: its page is a new one.
    pub(crate) fn listen(&self, window: &str, key: &str, port: u16, tell: Tell) -> io::Result<u16> {
        self.stop(window, key);
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, port))
            .or_else(|_taken| TcpListener::bind((Ipv4Addr::LOCALHOST, 0)))?;
        let address = listener.local_addr()?;
        let stopped = Arc::new(AtomicBool::new(false));
        let conns = Arc::new(Mutex::new(BTreeMap::new()));
        let accepting = {
            let (stopped, conns, next) = (stopped.clone(), conns.clone(), self.next.clone());
            thread::Builder::new()
                .name(format!("port-{port}"))
                .spawn(move || accept(&listener, &stopped, &conns, &next, &tell))?
        };
        held(&self.listening).insert(
            (window.to_owned(), key.to_owned()),
            Listening {
                address,
                stopped,
                accepting,
                conns,
            },
        );
        Ok(address.port())
    }

    /// Stops listening as `key` of `window`, its connections ended; nothing for one not listened for.
    pub(crate) fn stop(&self, window: &str, key: &str) {
        let key = (window.to_owned(), key.to_owned());
        let listening = held(&self.listening).remove(&key);
        if let Some(listening) = listening {
            listening.end();
        }
    }

    /// Stops every port of `window`, which closed.
    pub(crate) fn forget(&self, window: &str) {
        let gone: Vec<Listening> = held(&self.listening)
            .extract_if(.., |(of, _key), _listening| of == window)
            .map(|(_key, listening)| listening)
            .collect();
        for listening in gone {
            listening.end();
        }
    }

    /// Writes what the computer sent to connection `conn`; waits until it is taken.
    pub(crate) fn write(&self, conn: u32, bytes: &[u8]) -> io::Result<()> {
        let conn = self
            .conn(conn)
            .ok_or_else(|| io::Error::from(io::ErrorKind::NotConnected))?;
        (&conn.stream).write_all(bytes)
    }

    /// The computer sends no more on `conn`.
    pub(crate) fn end(&self, conn: u32) {
        if let Some(conn) = self.conn(conn) {
            // Closed by its other end meanwhile: ended already.
            drop(conn.stream.shutdown(Shutdown::Write));
        }
    }

    /// Lets `conn` go at once.
    pub(crate) fn drop_conn(&self, conn: u32) {
        if let Some(conn) = self.conn(conn) {
            conn.shut();
        }
    }

    /// The page sent on `bytes` of what `conn` gave: it may give as many more.
    pub(crate) fn took(&self, conn: u32, bytes: usize) {
        if let Some(conn) = self.conn(conn) {
            let mut unsent = held(&conn.unsent);
            *unsent = unsent.saturating_sub(bytes);
            conn.room.notify_all();
        }
    }

    fn conn(&self, id: u32) -> Option<Arc<Conn>> {
        held(&self.listening)
            .values()
            .find_map(|one| held(&one.conns).get(&id).cloned())
    }
}

/// Takes connections until stopped, each read by a thread of its own.
fn accept(
    listener: &TcpListener,
    stopped: &AtomicBool,
    conns: &Arc<Mutex<BTreeMap<u32, Arc<Conn>>>>,
    next: &AtomicU32,
    tell: &Tell,
) {
    for taken in listener.incoming() {
        if stopped.load(Ordering::SeqCst) {
            return;
        }
        let Ok(stream) = taken else {
            // The app holds as many files as it may: asked again at once, it answers the same.
            thread::sleep(REFUSED_FOR);
            continue;
        };
        if held(conns).len() >= MOST {
            continue;
        }
        // Without it a small answer waits for the one before it to be acknowledged.
        if stream.set_nodelay(true).is_err()
            || stream.set_write_timeout(Some(WRITE_WITHIN)).is_err()
        {
            continue;
        }
        let id = next.fetch_add(1, Ordering::SeqCst);
        let conn = Arc::new(Conn {
            stream,
            unsent: Mutex::new(0),
            room: Condvar::new(),
            gone: AtomicBool::new(false),
        });
        held(conns).insert(id, conn.clone());
        tell(id, Heard::Opened);
        let (reading, all) = (tell.clone(), conns.clone());
        let started = thread::Builder::new()
            .name(format!("port-conn-{id}"))
            .spawn(move || {
                read(id, &conn, &reading);
                held(&all).remove(&id);
            });
        if started.is_err() {
            held(conns).remove(&id);
            tell(id, Heard::Gone);
        }
    }
}

/// Reads `conn` to its end. A connection that only stopped sending stays until it is let go: the
/// computer's answer may still be on its way.
fn read(id: u32, conn: &Conn, tell: &Tell) {
    let mut chunk = vec![0; CHUNK];
    while conn.waits_for_room() {
        match (&conn.stream).read(&mut chunk) {
            Ok(0) if conn.gone.load(Ordering::SeqCst) => break,
            Ok(0) => {
                tell(id, Heard::Ended);
                let mut unsent = held(&conn.unsent);
                while !conn.gone.load(Ordering::SeqCst) {
                    unsent = conn
                        .room
                        .wait(unsent)
                        .unwrap_or_else(PoisonError::into_inner);
                }
                break;
            }
            Ok(count) => {
                *held(&conn.unsent) += count;
                tell(
                    id,
                    Heard::Read(chunk.get(..count).unwrap_or_default().to_vec()),
                );
            }
            Err(error) if error.kind() == io::ErrorKind::Interrupted => {}
            Err(_lost) => break,
        }
    }
    conn.shut();
    tell(id, Heard::Gone);
}

#[cfg(test)]
#[path = "ports_tests.rs"]
mod tests;
