//! Test-only helpers: a temporary directory that removes itself, and a stream that keeps the
//! JSON lines written to it.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

pub(crate) struct Scratch(PathBuf);

impl Scratch {
    pub(crate) fn new() -> Self {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |since| since.as_nanos());
        let name = format!(
            "desk-test-{}-{nanos}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        );
        let dir = std::env::temp_dir().join(name);
        std::fs::create_dir_all(&dir).unwrap();
        // The canonical path: macOS's temp directory is a symlink.
        Self(std::fs::canonicalize(&dir).unwrap())
    }

    pub(crate) fn path(&self) -> &Path {
        &self.0
    }

    /// Write `content` at `name` under the directory, creating its parents.
    pub(crate) fn file(&self, name: &str, content: impl AsRef<[u8]>) -> PathBuf {
        let path = self.0.join(name);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, content).unwrap();
        path
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// A stand-in for localixd serving terminals (`terminal/daemon/stand_in`), with a client of it.
pub(crate) struct Terminals {
    pub(crate) stand_in: crate::terminal::daemon::stand_in::terminals::Terminals,
    pub(crate) client: crate::terminal::daemon::Client,
    _dir: Scratch,
}

/// A stand-in holding at most `most` terminals, its client one that never starts a daemon.
pub(crate) fn terminals(most: usize) -> Terminals {
    use crate::terminal::daemon::{Client, stand_in};
    let dir = Scratch::new();
    let socket = dir.path().join("s");
    let stand_in = stand_in::terminals::Terminals::serve(socket.clone(), most).unwrap();
    let client = Client::new(
        socket,
        std::sync::Arc::new(|| Err("a stand-in only".into())),
    );
    Terminals {
        stand_in,
        client,
        _dir: dir,
    }
}

/// The stand-in every desk of the tests opens its terminals on, unless it was given its own:
/// room for as many as all the tests open at once.
fn shared() -> &'static Terminals {
    static SHARED: std::sync::OnceLock<Terminals> = std::sync::OnceLock::new();
    SHARED.get_or_init(|| terminals(usize::MAX))
}

/// The client of the shared stand-in (`shared`).
pub(crate) fn shared_terminals() -> crate::terminal::daemon::Client {
    shared().client.clone()
}

impl Terminals {
    /// The stand-in tells `session`'s terminal `method` (`_ai.localix/terminals/<method>`) with
    /// `params`, as localixd tells what it read of the program; back once the session heard it,
    /// since a read it asks after is answered after it, on the same connection.
    pub(crate) fn tell(
        &self,
        session: &crate::terminal::Session,
        method: &str,
        mut params: serde_json::Value,
    ) {
        use crate::terminal::daemon::stand_in::notify;
        params["terminalId"] = serde_json::json!(session.id());
        let told = notify(&format!("_ai.localix/terminals/{method}"), params);
        self.stand_in.stand_in().push(&told);
        let _ = session.last_lines(1);
    }
}

/// `Terminals::tell` on the shared stand-in, which a desk's sessions are opened on.
pub(crate) fn tell(session: &crate::terminal::Session, method: &str, params: serde_json::Value) {
    shared().tell(session, method, params);
}
