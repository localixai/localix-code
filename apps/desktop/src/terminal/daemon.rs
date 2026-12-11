//! localixd, as the app speaks to it: every terminal of the app is one of the daemon's
//! (`_ai.localix/terminals/*`, `localixd/docs/terminals.md`), which runs its program and keeps its
//! screen wherever the daemon runs, and a `Session` (`session.rs`) holds what this app is told of
//! it. The app speaks the protocol only, over the shared `serve`'s socket: one connection for
//! every terminal (`client.rs`), the daemon's frames kept (`screen.rs`), what else it tells read
//! (`told.rs`), the person's keys and pointer told as the contract names them (`keys.rs`,
//! `mac.rs`, `pointer.rs`), a link's stretch found in its row (`links.rs`), with the types
//! generated from the daemon's schema (`wire.rs`, `params.rs`). The same connection carries the
//! agents' calls to the person's Chrome (`chrome.rs`), the person's settings that localixd keeps
//! (`prefs.rs`), their projects (`projects.rs`), files (`files.rs`, `files_watch.rs`) and Git
//! (`git.rs`). Tests meet a stand-in for the daemon (`stand_in.rs`).

mod account;
mod chrome;
pub(super) mod client;
mod files;
mod files_watch;
mod git;
pub(super) mod keys;
pub(super) mod links;
mod mac;
pub(super) mod params;
pub(super) mod pointer;
mod prefs;
mod projects;
pub(super) mod screen;
mod told;
pub(super) mod wire;
mod ws;

#[cfg(any(test, feature = "test-server"))]
pub mod stand_in;

#[cfg(test)]
#[path = "daemon/fake_tests.rs"]
pub(crate) mod fake;

use std::path::PathBuf;

pub use account::{AccountHearer, AccountNow};
pub use chrome::Unreached;
pub use client::{Client, Starter};
pub use files::FileRefused;
pub use files_watch::{FilesHearer, FilesWatch};
pub use git::{GitChange, GitRefused};
pub use prefs::{Prefs, PrefsHearer};
pub use projects::ProjectsHearer;
pub(super) use told::{Front, Step, Told};
pub use wire::{Project, Refused};

/// Where the shared `serve` listens: `daemon.sock` in localixd's folder (`LOCALIXD_HOME`, else
/// `~/.localixd`), as the daemon and its SDK say.
#[must_use]
pub fn socket() -> Option<PathBuf> {
    let folder = match std::env::var_os("LOCALIXD_HOME") {
        Some(home) => PathBuf::from(home),
        None => PathBuf::from(std::env::var_os("HOME")?).join(".localixd"),
    };
    Some(folder.join("daemon.sock"))
}
