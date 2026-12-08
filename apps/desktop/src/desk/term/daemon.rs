//! A terminal's tab drawn from one of localixd's terminals rather than the app's own session,
//! while `terminal::daemon::SWITCH` is set where the app is opened (a temporary switch while the
//! move to the daemon's terminals is made): the person's shell run by the daemon in the same
//! folder, shown over the one connection the app keeps to the daemon's `serve`. The session the
//! desk started still answers the window tool until the contract carries what it reads. Any
//! failure (no localixd, a grant without `terminals.shell`) leaves the tab on the app's session.
//!
//! The same connection carries the agents' calls to the person's Chrome (`desk/chrome.rs`),
//! with or without the switch.

use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use crate::terminal::daemon::{self, Client, DaemonSurface};

/// How long localixd's `acp` may take to have its `serve` listening: it waits 20 s itself.
const START_MOST: Duration = Duration::from_secs(25);
/// The one connection to localixd for every tab of the app that shows one of its terminals and
/// every call to Chrome, made at the first; none where localixd's folder is not known. The app
/// is one person's, as the daemon it speaks to is.
static CLIENT: OnceLock<Option<Client>> = OnceLock::new();
/// The grid a terminal opens at, before its view says its own.
const OPENED: (u16, u16) = (80, 24);

/// The daemon's terminal for a tab opening in `dir`, where the switch is on and the daemon gives
/// one; none otherwise.
pub(super) fn surface(dir: &Path) -> Option<Arc<DaemonSurface>> {
    if !daemon::switched_on() {
        return None;
    }
    let client = shared()?;
    match DaemonSurface::open(client, dir, OPENED) {
        Ok(surface) => Some(Arc::new(surface)),
        Err(why) => {
            log::warn!("no terminal of localixd's, the app's own instead: {why}");
            None
        }
    }
}

/// The app's one connection to localixd, made at its first use.
pub(in crate::desk) fn shared() -> Option<&'static Client> {
    CLIENT.get_or_init(client).as_ref()
}

/// The client of the daemon's socket, its `serve` started by the localixd the app uses.
fn client() -> Option<Client> {
    Some(Client::new(daemon::socket()?, Arc::new(start)))
}

/// Makes the folder's `serve` run: the localixd the chats use, as `acp` with nothing to say,
/// starts one in the background (its log its own, its PATH the login shell's) and ends.
fn start() -> Result<(), String> {
    let path = crate::browser::commands_path();
    let found = crate::update::localixd().ready(path.as_deref(), &|_| {})?;
    let mut command = Command::new(&found.program);
    if let Some(path) = &path {
        command.env("PATH", path);
    }
    command
        .arg("acp")
        .stdin(Stdio::null())
        .stdout(Stdio::null());
    let mut child = (command.spawn()).map_err(|why| format!("localixd acp: {why}"))?;
    let pid = child.id();
    let (ended, waited) = std::sync::mpsc::sync_channel(1);
    let waiter = std::thread::Builder::new()
        .name("localixd-start".into())
        .spawn(move || drop(ended.send(child.wait())));
    waiter.map_err(|why| format!("no thread to wait for localixd: {why}"))?;
    match waited.recv_timeout(START_MOST) {
        Ok(Ok(status)) if status.success() => Ok(()),
        Ok(Ok(status)) => Err(format!("localixd acp ended {status}")),
        Ok(Err(why)) => Err(format!("localixd acp: {why}")),
        Err(_) => {
            if let Ok(pid) = libc::pid_t::try_from(pid) {
                // SAFETY: a signal to the child this function started and has not reaped.
                unsafe { libc::kill(pid, libc::SIGKILL) };
            }
            Err("localixd's serve did not start in 25 s".into())
        }
    }
}
