//! localixd's terminals in the app: a terminal the daemon runs and keeps the screen of
//! (`_ai.localix/terminals/*`, `localixd/docs/terminals.md`), shown in a view as the app's own
//! sessions are, through `surface::Surface`. The app speaks the protocol only, over the shared
//! `serve`'s socket: one connection for every terminal shown (`client.rs`), the daemon's frames
//! kept and drawn (`screen.rs`, `surface.rs`), the person's keys and pointer told as the contract
//! names them (`keys.rs`, `pointer.rs`), a link's stretch found in its row (`links.rs`), with the
//! types generated from the daemon's schema (`wire.rs`, `params.rs`). The same connection
//! carries the agents' calls to the person's Chrome (`chrome.rs`) and the person's settings
//! that localixd keeps (`prefs.rs`), and the person's projects (`projects.rs`).
//!
//! The window shows a daemon's terminal only while [`SWITCH`] is set where the app is opened: the
//! app's own sessions stay what every terminal is until the contract carries what they do.

mod chrome;
mod client;
mod files;
mod files_watch;
mod git;
mod keys;
mod links;
mod params;
mod pointer;
mod prefs;
mod projects;
mod screen;
mod surface;
mod wire;
mod ws;

#[cfg(test)]
#[path = "daemon/fake_tests.rs"]
pub(crate) mod fake;

use std::path::PathBuf;

pub use chrome::Unreached;
pub use client::{Client, Starter};
pub use files::FileRefused;
pub use files_watch::{FilesHearer, FilesWatch};
pub use git::{GitChange, GitRefused};
pub use prefs::{Prefs, PrefsHearer};
pub use projects::ProjectsHearer;
pub use surface::DaemonSurface;
pub use wire::Project;

/// Set (to anything but `0`) where the app is opened, a terminal's tab shows a terminal of
/// localixd's rather than one of the app's own: a temporary switch while the move to the
/// daemon's terminals is made.
pub const SWITCH: &str = "LOCALIX_CODE_DAEMON_TERMINALS";

/// Whether the switch is on.
#[must_use]
pub fn switched_on() -> bool {
    std::env::var_os(SWITCH).is_some_and(|value| !value.is_empty() && value != "0")
}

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
