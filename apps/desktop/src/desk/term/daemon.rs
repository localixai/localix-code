//! The app's one connection to localixd: every terminal of the app is one of the daemon's,
//! opened and shown over it, and the same connection carries the agents' calls to the person's
//! Chrome (`desk/chrome.rs`), their settings, projects, files and Git. Made at the first use,
//! with the daemon's `serve` started by the localixd the app uses when it does not answer.

use std::process::{Command, Stdio};
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use crate::terminal::daemon::{self, Client};

/// How long localixd's `acp` may take to have its `serve` listening: it waits 20 s itself.
const START_MOST: Duration = Duration::from_secs(25);
/// The one connection to localixd for every tab of the app that shows one of its terminals and
/// every call to Chrome, made at the first; none where localixd's folder is not known. The app
/// is one person's, as the daemon it speaks to is.
static CLIENT: OnceLock<Option<Client>> = OnceLock::new();

/// The app's one connection to localixd, made at its first use. A unit test has none (it gives
/// its desk a stand-in's); a test build has one only to the stand-in its home serves
/// (`LOCALIXD_HOME`), never the person's.
pub(in crate::desk) fn shared() -> Option<&'static Client> {
    let stand_in = std::env::var_os("LOCALIXD_HOME").is_some();
    if cfg!(test) || (cfg!(feature = "test-server") && !stand_in) {
        return None;
    }
    CLIENT.get_or_init(client).as_ref()
}

/// The client of the daemon's socket, its `serve` started by the localixd the app uses; a test
/// build's never starts one.
fn client() -> Option<Client> {
    if cfg!(feature = "test-server") {
        let none = || Err("a test build starts no localixd".to_owned());
        return Some(Client::new(daemon::socket()?, Arc::new(none)));
    }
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
