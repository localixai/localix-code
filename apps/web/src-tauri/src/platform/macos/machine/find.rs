//! This Mac's localixd, as the desktop app starts it (ported from
//! `apps/desktop/src/desk/term/daemon.rs`, TERM-120): where its shared `serve` listens
//! (`daemon.sock` in `LOCALIXD_HOME`, else `~/.localixd`), the login shell's PATH (an app
//! started from the Finder has only the system's), and `serve` made to run when none answers by
//! the copy the keeper chooses (`keeper.rs`), installed first when there is none: `localixd acp`
//! with nothing to say starts one in the background and ends.

use std::ffi::{OsStr, OsString};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::{Mutex, PoisonError};
use std::time::Duration;

use super::super::keeper::Keeper;

/// Cached login shell PATH once successfully resolved, avoiding repeated 5 s shell spawns.
static CACHED_PATH: Mutex<Option<String>> = Mutex::new(None);
/// Serializes `start()` calls so `begin()` and concurrent `machine_open()` never race.
static STARTING: Mutex<()> = Mutex::new(());

/// How long `acp` may take to have its `serve` listening: it waits 20 s itself.
const START_MOST: Duration = Duration::from_secs(25);
/// How long the login shell may take to say its PATH (a version manager's setup is slow).
const ASK_MOST: Duration = Duration::from_secs(5);
const MARK: &str = "__LOCALIX_PATH__";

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

/// Where `serve` listens, given `LOCALIXD_HOME` and `HOME`.
pub(crate) fn socket_in(
    localixd_home: Option<OsString>,
    home: Option<OsString>,
) -> Option<PathBuf> {
    let folder = match localixd_home {
        Some(folder) => PathBuf::from(folder),
        None => PathBuf::from(home?).join(".localixd"),
    };
    Some(folder.join("daemon.sock"))
}

/// Where `serve` listens on this Mac.
pub(crate) fn socket() -> Option<PathBuf> {
    socket_in(std::env::var_os("LOCALIXD_HOME"), std::env::var_os("HOME"))
}

/// The login shell's PATH, cached once resolved, or none when it does not say it in time.
pub(crate) fn login_path() -> Option<String> {
    if let Some(cached) = CACHED_PATH
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .clone()
    {
        return Some(cached);
    }
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
    let mut asked = Command::new(shell);
    asked.args([
        "-l",
        "-i",
        "-c",
        &format!("printf '\\n{MARK}%s{MARK}\\n' \"$PATH\""),
    ]);
    asked.stdin(Stdio::null()).stderr(Stdio::null());
    let out = run_within(asked, ASK_MOST).ok()?;
    let found = path_in(&out)?;
    *CACHED_PATH.lock().unwrap_or_else(PoisonError::into_inner) = Some(found.clone());
    Some(found)
}

/// The PATH between the marks in what the shell printed (its own greeting may come first).
pub(crate) fn path_in(out: &str) -> Option<String> {
    let start = out.find(MARK)? + MARK.len();
    let end = out[start..].find(MARK)? + start;
    Some(out[start..end].to_owned()).filter(|path| !path.is_empty())
}

/// Makes `serve` run: `localixd acp` with nothing to say starts it and ends. The copy is the one
/// the keeper chooses, installed now when there is none.
pub(crate) fn start(keeper: &Keeper) -> Result<(), Unreached> {
    let _guard = STARTING.lock().unwrap_or_else(PoisonError::into_inner);
    if socket().is_some_and(|sock| std::os::unix::net::UnixStream::connect(sock).is_ok()) {
        return Ok(());
    }
    let path = login_path();
    let found = keeper
        .ready(path.as_deref().map(OsStr::new))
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
    let status = run_status(command, START_MOST).map_err(Unreached::NotStarted)?;
    if status.success() {
        Ok(())
    } else {
        Err(Unreached::NotStarted(format!(
            "localixd acp ended {status}"
        )))
    }
}

/// `command`'s output, when it ends within `most`.
fn run_within(mut command: Command, most: Duration) -> Result<String, String> {
    command.stdout(Stdio::piped());
    let child = command.spawn().map_err(|why| why.to_string())?;
    let pid = child.id();
    let (done, waited) = std::sync::mpsc::sync_channel(1);
    std::thread::spawn(move || drop(done.send(child.wait_with_output())));
    match waited.recv_timeout(most) {
        Ok(Ok(out)) => Ok(String::from_utf8_lossy(&out.stdout).into_owned()),
        Ok(Err(why)) => Err(why.to_string()),
        Err(_) => Err(stopped(pid, most)),
    }
}

/// How `command` ended, when it ends within `most`.
fn run_status(mut command: Command, most: Duration) -> Result<std::process::ExitStatus, String> {
    let mut child = command.spawn().map_err(|why| why.to_string())?;
    let pid = child.id();
    let (done, waited) = std::sync::mpsc::sync_channel(1);
    std::thread::spawn(move || drop(done.send(child.wait())));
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
    use super::{path_in, socket_in};
    use std::path::PathBuf;

    #[test]
    fn serve_listens_in_localixds_folder() {
        let home = Some("/Users/a".into());
        assert_eq!(
            socket_in(None, home.clone()),
            Some(PathBuf::from("/Users/a/.localixd/daemon.sock"))
        );
        assert_eq!(
            socket_in(Some("/tmp/x".into()), home),
            Some(PathBuf::from("/tmp/x/daemon.sock"))
        );
        assert_eq!(socket_in(None, None), None);
    }

    #[test]
    fn the_path_is_read_between_the_marks() {
        let out = "Welcome!\n__LOCALIX_PATH__/usr/bin:/bin__LOCALIX_PATH__\n";
        assert_eq!(path_in(out).as_deref(), Some("/usr/bin:/bin"));
        assert_eq!(path_in("nothing"), None);
    }
}
