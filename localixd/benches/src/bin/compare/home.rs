//! A daemon's folder for one run (`LOCALIXD_HOME`), made fresh and removed after
//! (test-fixture-raii), with one harness: the test kit's fake agent as `fake-agent bench`, its
//! sessions made up front, and the daemon's own store naming each of them as a session it made
//! for a client and the person wrote in, since those are the ones a daemon lists (AGENTS.md D5);
//! the built-in harnesses are hidden so the machine's own agents never enter a run.

use crate::Failure;
use localixd_store::SqliteStore;
use rusqlite::{Connection, params};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

static MADE: AtomicU64 = AtomicU64::new(0);
static LOGS: AtomicU64 = AtomicU64::new(0);

/// 2026-11-22T00:00:00Z, from which the kept sessions' moments count a minute each, as the fake
/// agent's do.
const KEPT_FROM_MS: i64 = 1_795_305_600_000;

/// One session the daemon made, its harness keeps and the person wrote in.
const KEEP: &str = "insert into sessions (id, harness, harness_session, cwd, kept, origin, \
     auto_title, created_at, prompted_at, message_at) \
     values (?1, 'fake', ?2, ?3, 1, 'made', ?4, ?5, ?5, ?5)";

/// Narrows the daemon's folder to its owner (S4): 0700 on Unix; on Windows a folder in the
/// user's own temporary folder is the user's already, and the daemon puts its access list on it.
#[cfg(unix)]
fn owner_only(path: &Path) -> std::io::Result<()> {
    use std::os::unix::fs::PermissionsExt as _;
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o700))
}

/// Narrows the daemon's folder to its owner (S4): 0700 on Unix; on Windows a folder in the
/// user's own temporary folder is the user's already, and the daemon puts its access list on it.
#[cfg(not(unix))]
fn owner_only(path: &Path) -> std::io::Result<()> {
    // Read only to say a folder that is not there, as setting its mode would.
    std::fs::metadata(path).map(drop)
}

/// What the fake harness holds when the daemon starts it.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Store {
    /// Sessions in the work folder.
    pub(crate) sessions: u32,
    /// How many of them replay a history.
    pub(crate) held: u32,
    /// The bytes of text each such history holds.
    pub(crate) history_bytes: u64,
}

impl Store {
    /// A harness with no sessions yet.
    pub(crate) const EMPTY: Self = Self {
        sessions: 0,
        held: 0,
        history_bytes: 0,
    };
}

/// A run's folders: the daemon's own (0700), the one sessions work in, and their parent.
#[derive(Debug)]
pub(crate) struct Home {
    root: PathBuf,
}

impl Home {
    /// Makes the folders and the daemon's `harnesses.toml`, whose one harness runs the fake agent
    /// at `harness` with `store`.
    pub(crate) fn new(harness: &Path, store: Store) -> Result<Self, Failure> {
        let made = MADE.fetch_add(1, Ordering::Relaxed);
        let root =
            std::env::temp_dir().join(format!("localixd-compare-{}-{made}", std::process::id()));
        let home = Self { root };
        let io = |e: std::io::Error| Failure::io("the run's folder", &e);
        std::fs::create_dir_all(home.daemon()).map_err(io)?;
        owner_only(&home.daemon()).map_err(io)?;
        std::fs::create_dir_all(home.work()).map_err(io)?;
        let argv = [
            harness.display().to_string(),
            "bench".to_owned(),
            home.work().display().to_string(),
            store.sessions.to_string(),
            store.held.to_string(),
            store.history_bytes.to_string(),
        ];
        let argv: Vec<String> = argv
            .iter()
            .map(|arg| serde_json::Value::from(arg.as_str()).to_string())
            .collect();
        let harnesses = format!(
            "default = \"fake\"\n\n\
             [[harness]]\nid = \"fake\"\nname = \"Fake\"\nargv = [{}]\n",
            argv.join(", ")
        );
        std::fs::write(home.daemon().join("harnesses.toml"), harnesses).map_err(io)?;
        if store.sessions > 0 {
            home.keep(store.sessions)?;
        }
        Ok(home)
    }

    /// Writes the daemon's store with `sessions` sessions, the fake agent's own ids behind ours:
    /// the file and its tables are the store's to make, the rows go in one transaction.
    fn keep(&self, sessions: u32) -> Result<(), Failure> {
        let refused = |e: rusqlite::Error| Failure::new(format!("the kept sessions: {e}"));
        let path = self.daemon().join("daemon.db");
        SqliteStore::open(&path)
            .and_then(SqliteStore::close)
            .map_err(|e| Failure::new(format!("the daemon's store: {e}")))?;
        let work = self.work().display().to_string();
        let mut store = Connection::open(&path).map_err(refused)?;
        let kept = store.transaction().map_err(refused)?;
        {
            let mut insert = kept.prepare(KEEP).map_err(refused)?;
            for index in 1..=sessions {
                let id = format!("00000000-0000-4000-8000-{index:012}");
                let at = KEPT_FROM_MS + i64::from(index) * 60_000;
                let theirs = format!("bench-{index}");
                let title = format!("bench {index}");
                insert
                    .execute(params![id, theirs, work, title, at])
                    .map_err(refused)?;
            }
        }
        kept.commit().map_err(refused)
    }

    /// A file of its own for the stderr of the next program started here.
    pub(crate) fn log(&self) -> PathBuf {
        let next = LOGS.fetch_add(1, Ordering::Relaxed);
        self.root.join(format!("program-{next}.log"))
    }

    /// The daemon's own folder.
    pub(crate) fn daemon(&self) -> PathBuf {
        self.root.join("home")
    }

    /// The folder sessions work in.
    pub(crate) fn work(&self) -> PathBuf {
        self.root.join("work")
    }
}

impl Drop for Home {
    fn drop(&mut self) {
        // A folder that cannot be removed stays in the temporary folder; the figures stand.
        let _left = std::fs::remove_dir_all(&self.root);
    }
}
