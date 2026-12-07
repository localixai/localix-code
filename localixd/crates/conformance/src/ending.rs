//! Ending a daemon a run started, the same way on every system: asked as `localixd stop` asks
//! (the process adapter's `ask_to_end`: SIGTERM on Unix, its stop pipe on Windows), and ended at
//! once when it does not go.

use std::io;
use std::process::{Command, ExitStatus, Stdio};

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
