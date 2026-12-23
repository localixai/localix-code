//! This Mac's localixd, as the app starts it: `serve` made to run when none answers, by the copy the
//! keeper chooses (`keeper.rs`), installed first when there is none: `localixd acp` with nothing to
//! say starts one in the background and ends. Where `serve` listens and the login shell's PATH (an
//! app started from the Finder has only the system's) are the SDK's to say.

use std::process::{Command, Output, Stdio};
use std::sync::Mutex;
use std::time::Duration;

use localixd_sdk::find::{login_path, socket};

use super::super::keeper::{Keeper, held};

/// Serializes `start()` calls so `begin()` and concurrent `machine_open()` never race.
static STARTING: Mutex<()> = Mutex::new(());

/// How long `acp` may take to have its `serve` listening: it waits 20 s itself.
const START_MOST: Duration = Duration::from_secs(25);
/// Why this Mac's localixd is not reached.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Unreached {
    /// No copy anywhere the app looks, and none could be installed: why.
    NotInstalled(String),
    /// The home is not known (no `HOME`).
    NoHome,
    /// The copy found did not start its `serve`: why.
    NotStarted(String),
    /// The socket did not take the connection: why.
    Socket(String),
}

impl Unreached {
    /// What the person is told.
    pub(crate) fn said(&self) -> String {
        match self {
            Self::NotInstalled(why) => format!("localixd could not be installed: {why}"),
            Self::NoHome => "this Mac’s home folder is not known".into(),
            Self::NotStarted(why) => format!("localixd did not start: {why}"),
            Self::Socket(why) => format!("localixd did not answer: {why}"),
        }
    }
}

/// Makes `serve` run: `localixd acp` with nothing to say starts it and ends. The copy is the one
/// the keeper chooses, installed now when there is none.
pub(crate) fn start(keeper: &Keeper) -> Result<(), Unreached> {
    let _guard = held(&STARTING);
    if socket().is_some_and(|sock| std::os::unix::net::UnixStream::connect(sock).is_ok()) {
        return Ok(());
    }
    let path = login_path();
    let found = keeper
        .ready(path.as_deref())
        .map_err(Unreached::NotInstalled)?;
    let mut command = Command::new(found.program);
    if let Some(path) = &path {
        command.env("PATH", path);
    }
    command
        .arg("acp")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    let ended = run_within(command, START_MOST).map_err(Unreached::NotStarted)?;
    let status = ended.status;
    if status.success() {
        Ok(())
    } else {
        Err(Unreached::NotStarted(format!(
            "localixd acp ended {status}"
        )))
    }
}

/// How `command` ended and what it wrote to its pipes, when it ends within `most`.
fn run_within(mut command: Command, most: Duration) -> Result<Output, String> {
    let child = command.spawn().map_err(|why| why.to_string())?;
    let pid = child.id();
    let (done, waited) = std::sync::mpsc::sync_channel(1);
    std::thread::spawn(move || drop(done.send(child.wait_with_output())));
    match waited.recv_timeout(most) {
        Ok(ended) => ended.map_err(|why| why.to_string()),
        Err(_) => Err(stopped(pid, most)),
    }
}

/// A child that ran too long is stopped, and that is said.
fn stopped(pid: u32, most: Duration) -> String {
    let _ = Command::new("/bin/kill")
        .args(["-9", &pid.to_string()])
        .status();
    format!("it did not end in {} s", most.as_secs())
}

#[cfg(test)]
mod tests {
    use super::run_within;
    use std::process::{Command, Stdio};
    use std::time::Duration;

    #[test]
    fn a_child_is_heard_to_its_end_and_a_late_one_is_stopped() {
        let sh = |line: &str| {
            let mut command = Command::new("/bin/sh");
            command.args(["-c", line]).stdout(Stdio::piped());
            command
        };
        let most = Duration::from_secs(10);
        let ended = run_within(sh("echo said; exit 3"), most);
        let ended = ended.map(|out| (out.status.code(), out.stdout));
        assert_eq!(ended, Ok((Some(3), b"said\n".to_vec())));
        let late = run_within(sh("exec sleep 5"), Duration::from_millis(200));
        assert_eq!(late.map(drop), Err("it did not end in 0 s".to_owned()));
    }
}
