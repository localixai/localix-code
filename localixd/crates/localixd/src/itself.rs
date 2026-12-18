//! What the daemon reads of itself for `_ai.localix/daemon/info` and `_ai.localix/daemon/logs`:
//! where it lives and listens (set once, when it starts serving), and what changes as it runs,
//! read anew at each ask off the async threads: its store's size, its link's state from
//! `link.status.json` (only when this process wrote it), and the last lines of its log's file
//! with the one moved aside before it, read into entries by the core's own reading
//! (`localixd_core::daemon::lines`). Never a credential: the link's file names none, and the log
//! was redacted as it was written (`crate::log`).

use std::path::{Path, PathBuf};
use std::sync::Arc;

use localixd_contracts::ext::daemon::{
    DaemonLink, DaemonProgram, DaemonStore, LinkState, ProgramPlace,
};
use localixd_contracts::wire::Count;
use localixd_core::daemon::lines;
use localixd_core::{DaemonFacts, LogAsk, LogTail};
use localixd_link::status::{LinkStatus, State};

use crate::link::files::LINK_STATUS;

/// The daemon's own places, as it started serving.
#[derive(Debug, Clone)]
pub struct Itself {
    /// Its folder (`~/.localixd`).
    pub home: PathBuf,
    /// Its log's file; none when it writes to its error output.
    pub log_file: Option<PathBuf>,
    /// Logger handle, flushed before reading `log_file` so recent lines are visible.
    pub log: crate::log::Logger,
    /// The socket `serve` listens on; none on stdio.
    pub socket: Option<PathBuf>,
    /// The TCP address `serve` listens on; none when it listens on none.
    pub tcp: Option<String>,
    /// The file its program runs from; none when the system did not say.
    pub program: Option<PathBuf>,
}

fn shown(path: &Path) -> String {
    path.to_string_lossy().into_owned()
}

/// A size as a wire count (a file past 2^53 bytes is said as the most a count holds).
fn count(bytes: u64) -> Count {
    Count::new(bytes).unwrap_or_else(|_past| Count::constant::<{ (1 << 53) - 1 }>())
}

impl Itself {
    /// The daemon in `home` with `env`, its log `log`, listening as `listening` says (none on
    /// stdio); its program as the system names it (`crate::watch::program_file`).
    #[must_use]
    pub fn of(
        home: &Path,
        env: &std::collections::BTreeMap<String, String>,
        log: crate::log::Logger,
        listening: Option<&crate::listen::Listening>,
    ) -> Self {
        Self {
            home: home.to_owned(),
            log_file: log.file().map(Path::to_owned),
            log,
            socket: listening.map(|on| on.socket().to_owned()),
            tcp: listening.and_then(|on| on.tcp().map(str::to_owned)),
            program: crate::watch::program_file(env).ok(),
        }
    }

    /// What it is now, read off the async threads.
    ///
    /// # Errors
    /// The read's task failing (a panic), said as text.
    pub async fn facts(self: Arc<Self>) -> Result<DaemonFacts, String> {
        tokio::task::spawn_blocking(move || self.read_facts())
            .await
            .map_err(|failed| failed.to_string())
    }

    fn read_facts(&self) -> DaemonFacts {
        let store = self.home.join("daemon.db");
        let size = |path: &Path| std::fs::metadata(path).map_or(0, |meta| meta.len());
        let bytes = size(&store) + size(&self.home.join("daemon.db-wal"));
        let program = self.program.as_deref().map_or_else(
            || DaemonProgram {
                path: String::new(),
                place: ProgramPlace::Elsewhere.into(),
            },
            |program| DaemonProgram {
                path: shown(program),
                place: if program.starts_with(&self.home) {
                    ProgramPlace::Own
                } else {
                    ProgramPlace::Elsewhere
                }
                .into(),
            },
        );
        DaemonFacts {
            pid: count(u64::from(std::process::id())),
            folder: shown(&self.home),
            log_file: self.log_file.as_deref().map(shown),
            socket: self.socket.as_deref().map(shown),
            tcp: self.tcp.clone(),
            store: DaemonStore {
                path: shown(&store),
                format: count(u64::from(localixd_store::STORE_VERSION)),
                bytes: count(bytes),
            },
            link: self.link(),
            program,
        }
    }

    /// The link as this process's keeper last wrote it; none when it keeps no link (an earlier
    /// run's file, or none at all).
    fn link(&self) -> Option<DaemonLink> {
        let text = std::fs::read_to_string(self.home.join(LINK_STATUS)).ok()?;
        let status = LinkStatus::parse(&text).filter(|status| status.pid == std::process::id())?;
        let state = match status.state {
            State::Off => LinkState::Off,
            State::Up => LinkState::Up,
            // Replaced by a newer link of this device: down, as a client draws it; the reason
            // is the status file's last error.
            State::Down | State::Replaced => LinkState::Down,
        };
        Some(DaemonLink {
            state: state.into(),
            url: status.url,
            since: status.since,
        })
    }

    /// The last lines `ask` names of its log's file, and the one moved aside before it when the
    /// file alone has too few; none at all when it writes to its error output.
    ///
    /// # Errors
    /// A file there that cannot be read (its rights), or the read's task failing, said as text.
    pub async fn log_tail(self: Arc<Self>, ask: LogAsk) -> Result<LogTail, String> {
        let Some(file) = self.log_file.clone() else {
            return Ok(LogTail {
                file: None,
                entries: Vec::new(),
            });
        };
        let log = self.log;
        tokio::task::spawn_blocking(move || {
            log.flush();
            tail(&file, ask)
        })
        .await
        .map_err(|failed| failed.to_string())?
    }
}

/// A file's text; empty when it is not there (nothing logged yet, nothing moved aside).
fn text(path: &Path) -> Result<String, String> {
    match std::fs::read(path) {
        Ok(bytes) => Ok(String::from_utf8_lossy(&bytes).into_owned()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        Err(error) => Err(format!("{}: {error}", path.display())),
    }
}

fn tail(file: &Path, ask: LogAsk) -> Result<LogTail, String> {
    let newer = text(file)?;
    let mut entries = lines::tail(&[&newer], ask.lines, ask.least);
    if entries.len() < ask.lines {
        let kept = localixd_fs::append::Appender::new(file.to_owned(), 0);
        let older = text(kept.aside())?;
        entries = lines::tail(&[&older, &newer], ask.lines, ask.least);
    }
    Ok(LogTail {
        file: Some(shown(file)),
        entries,
    })
}
