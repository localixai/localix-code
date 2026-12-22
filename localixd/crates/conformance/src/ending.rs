//! Ending a daemon a run started, the same way on every system: asked as `localixd stop` asks
//! (the process adapter's `ask_to_end`: SIGTERM on Unix, its stop pipe on Windows), and ended at
//! once when it does not go; and the wait for its end, on a thread of its own ([`thread`]).

use crate::Failure;
use std::io;
use std::process::{Child, Command, ExitStatus, Stdio};
use std::sync::mpsc::sync_channel;
use std::thread::JoinHandle;
use std::time::Duration;

/// Asks the process `pid` to end, as `localixd stop` does.
///
/// # Errors
/// What the system said (it is gone, or not this user's).
pub fn ask_to_end(pid: u32) -> io::Result<()> {
    localixd_process::ask_to_end(pid)
}

/// Ends the process `pid` now, with no word to it: the system's own command for that.
///
/// # Errors
/// When the command cannot be run.
pub fn kill_now(pid: u32) -> io::Result<ExitStatus> {
    let pid = pid.to_string();
    #[cfg(unix)]
    let mut command = {
        let mut command = Command::new("kill");
        command.args(["-9", &pid]);
        command
    };
    #[cfg(windows)]
    let mut command = {
        let mut command = Command::new("taskkill");
        command.args(["/F", "/PID", &pid]);
        command
    };
    command.stdout(Stdio::null()).stderr(Stdio::null()).status()
}

/// What `wait` gives of `child` once it ended; a child that has not ended `within` is killed, and
/// there is none.
pub(crate) fn ended_within<T: Send + 'static>(
    child: Child,
    within: Duration,
    wait: fn(Child) -> T,
) -> Option<T> {
    let pid = child.id();
    let (done, ended) = sync_channel(1);
    let waiting = thread("wait", move || {
        // A closed channel means the caller gave up waiting: nothing to tell.
        let _nobody_waits = done.send(wait(child));
    });
    if waiting.is_ok()
        && let Ok(how) = ended.recv_timeout(within)
    {
        return Some(how);
    }
    if let Err(error) = kill_now(pid) {
        eprintln!("conformance: kill {pid}: {error}");
    }
    None
}

/// `body` on a thread named `name`.
///
/// # Errors
/// A [`Failure`] when the thread cannot start.
pub(crate) fn thread<T: Send + 'static>(
    name: &str,
    body: impl FnOnce() -> T + Send + 'static,
) -> Result<JoinHandle<T>, Failure> {
    std::thread::Builder::new()
        .name(name.into())
        .spawn(body)
        .map_err(|error| Failure(format!("{name}: {error}")))
}
