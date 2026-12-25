//! What a long command is doing, for a person watching it: its steps as each starts and ends, and
//! the bytes of its downloads as they come. A command tells a [`Progress`]; a terminal draws it
//! (`term.rs`), a warm-up's report tells clients its bytes (`crate::warm::report`). Steps go by a
//! bounded channel and the bytes by one that keeps the newest value alone (P2, S6): the threads
//! reading the downloads write it, a drawer reads it at its next frame, a report when it moves.

use std::future::Future;
use std::sync::Arc;
use std::time::Duration;

use localixd_http::Seen;
use tokio::sync::{mpsc, watch};
use tokio::time::Instant;

mod term;
#[cfg(test)]
mod tests;
mod view;

pub use term::{Watching, watch};
pub use view::{Look, View};

/// What a command says of a step.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Event {
    /// A step began; `download` when its bytes are counted.
    Started {
        /// What it does, as a person reads it.
        label: String,
        /// Whether it is a download.
        download: bool,
    },
    /// The step that began last ended, well or not.
    Ended {
        /// Whether it did what it set out to.
        ok: bool,
    },
}

/// What a command has downloaded, file by file.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Downloaded {
    /// The bytes of the downloads before the one that runs.
    before: u64,
    /// Whether another download follows, its size not known yet.
    more: bool,
    /// The files of the download that runs, or ran last: each its bytes so far, and the size the
    /// server declared.
    files: Vec<(u64, Option<u64>)>,
}

impl Downloaded {
    /// The download that runs: its bytes so far, and their size once every file's is declared.
    #[must_use]
    pub fn now(&self) -> (u64, Option<u64>) {
        let received = self.files.iter().map(|(received, _)| received).sum();
        let size = self.files.iter().map(|(_, size)| *size).sum();
        (received, size)
    }

    /// Everything the command downloads, as one: none before it downloads anything, and no size
    /// while more is to follow.
    #[must_use]
    pub fn whole(&self) -> Option<(u64, Option<u64>)> {
        if self.files.is_empty() {
            return None;
        }
        let (received, size) = self.now();
        let size = size.filter(|_| !self.more);
        Some((
            self.before.saturating_add(received),
            size.map(|size| self.before.saturating_add(size)),
        ))
    }
}

/// How often a client is told the bytes at most: often enough for a bar that moves, and a slow
/// client's outbox is not filled with it.
const TOLD_EVERY: Duration = Duration::from_millis(250);

/// What a command downloads, as a client is told it while it goes: the newest bytes alone, at most
/// once each [`TOLD_EVERY`], and nothing while they do not move.
#[derive(Debug)]
pub struct Counting {
    downloaded: watch::Receiver<Downloaded>,
    next: Instant,
    told: Option<(u64, Option<u64>)>,
}

impl Counting {
    /// The bytes so far and their size once known, when they next are news; never, once nobody
    /// counts any more: only the work's end is left to wait for.
    pub async fn news(&mut self) -> (u64, Option<u64>) {
        loop {
            tokio::time::sleep_until(self.next).await;
            if self.downloaded.changed().await.is_err() {
                std::future::pending::<()>().await;
            }
            let now = self.downloaded.borrow_and_update().whole();
            if let Some(bytes) = now.filter(|_| now != self.told) {
                self.told = now;
                self.next = Instant::now() + TOLD_EVERY;
                return bytes;
            }
        }
    }
}

/// Where a command tells its steps, to a drawer or nowhere, and its bytes, to whoever reads them
/// ([`Progress::downloaded`]).
#[derive(Debug, Clone, Default)]
pub struct Progress {
    sender: Option<mpsc::Sender<Event>>,
    downloaded: watch::Sender<Downloaded>,
}

impl Progress {
    /// A progress whose steps are told to nobody.
    #[must_use]
    pub fn none() -> Self {
        Self::default()
    }

    fn to(sender: mpsc::Sender<Event>) -> Self {
        Self {
            sender: Some(sender),
            downloaded: watch::Sender::default(),
        }
    }

    /// The bytes as they are now, and a word each time they move: the newest alone is kept.
    #[must_use]
    pub fn downloaded(&self) -> watch::Receiver<Downloaded> {
        self.downloaded.subscribe()
    }

    /// The bytes as a client is told them.
    #[must_use]
    pub fn counting(&self) -> Counting {
        Counting {
            downloaded: self.downloaded(),
            next: Instant::now(),
            told: None,
        }
    }

    /// Runs `work` as the step `label`: begun before it, ended with how it went.
    ///
    /// # Errors
    /// What `work` fails with.
    pub async fn step<T, E>(
        &self,
        label: impl Into<String>,
        work: impl Future<Output = Result<T, E>>,
    ) -> Result<T, E> {
        self.run(label.into(), false, work).await
    }

    /// [`Progress::step`] for a download, whose bytes [`Progress::seen`] counts.
    ///
    /// # Errors
    /// What `work` fails with.
    pub async fn download<T, E>(
        &self,
        label: impl Into<String>,
        work: impl Future<Output = Result<T, E>>,
    ) -> Result<T, E> {
        self.downloads(label, 1, work).await
    }

    /// [`Progress::download`] of `files` files at once, each counted by its own
    /// [`Progress::seen_of`].
    ///
    /// # Errors
    /// What `work` fails with.
    pub async fn downloads<T, E>(
        &self,
        label: impl Into<String>,
        files: usize,
        work: impl Future<Output = Result<T, E>>,
    ) -> Result<T, E> {
        self.downloaded.send_modify(|downloaded| {
            let (ran, _) = downloaded.now();
            downloaded.before = downloaded.before.saturating_add(ran);
            downloaded.files = vec![(0, None); files];
        });
        self.run(label.into(), true, work).await
    }

    /// What a download tells as it goes: its bytes, kept for whoever reads them next.
    #[must_use]
    pub fn seen(&self) -> Seen {
        self.seen_of(0)
    }

    /// [`Progress::seen`] for the file `at` of several.
    #[must_use]
    pub fn seen_of(&self, at: usize) -> Seen {
        let downloaded = self.downloaded.clone();
        Arc::new(move |received, size| {
            downloaded.send_modify(|downloaded| {
                if let Some(file) = downloaded.files.get_mut(at) {
                    *file = (received, size);
                }
            });
        })
    }

    /// Whether another download follows the ones told: until it is known, what the command
    /// downloads has no size as a whole.
    pub fn more_follows(&self, more: bool) {
        self.downloaded
            .send_modify(|downloaded| downloaded.more = more);
    }

    /// Takes back what was counted: another program downloads it again, and nobody counts that.
    pub fn uncounted(&self) {
        self.downloaded.send_replace(Downloaded::default());
    }

    async fn run<T, E>(
        &self,
        label: String,
        download: bool,
        work: impl Future<Output = Result<T, E>>,
    ) -> Result<T, E> {
        self.send(Event::Started { label, download }).await;
        let ended = work.await;
        self.send(Event::Ended { ok: ended.is_ok() }).await;
        ended
    }

    async fn send(&self, event: Event) {
        if let Some(sender) = &self.sender {
            // A drawer that stopped (the terminal went away) costs the drawing, not the command.
            drop(sender.send(event).await);
        }
    }
}
