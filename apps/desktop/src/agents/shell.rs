//! The PATH of the person's login shell, which their terminal has and an app started from the
//! Finder does not: asked of the shell within a deadline, the shell stopped past it, and kept a
//! while.

use std::io::{Read as _, Seek as _, SeekFrom};
use std::os::unix::fs::OpenOptionsExt as _;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

/// What a program said and how it ended.
struct Ran {
    ok: bool,
    /// Its output, with its errors after it.
    out: String,
}

/// How long a PATH read is kept: the person installs a version manager or edits their profile
/// while the app runs. A read that failed is not tried again for a shorter while.
const KEPT: Duration = Duration::from_secs(300);
const KEPT_FAILED: Duration = Duration::from_secs(60);

/// What the PATH is printed between, so what an rc file or the shell itself prints is not taken for it.
const MARK: &str = "__LLX_PATH__";

/// How long the login shell has to say its PATH.
const ASK_WITHIN: Duration = Duration::from_secs(10);

/// How long a caller waits for another's question while it has a PATH read before to go on with.
const STALE_WAIT: Duration = Duration::from_secs(1);

/// What the login shell's reads have come to.
struct Known {
    /// The last read: when it was made, and the PATH it said (none when the shell did not).
    read: Option<(Instant, Option<String>)>,
    /// A caller is asking the shell now.
    asking: bool,
}

impl Known {
    fn fresh(&self) -> bool {
        (self.read.as_ref()).is_some_and(|(at, path)| {
            at.elapsed() < if path.is_some() { KEPT } else { KEPT_FAILED }
        })
    }

    fn path(&self) -> Option<String> {
        self.read.as_ref().and_then(|(_, path)| path.clone())
    }
}

static KNOWN: std::sync::Mutex<Known> = std::sync::Mutex::new(Known {
    read: None,
    asking: false,
});
static ANSWERED: std::sync::Condvar = std::sync::Condvar::new();

/// The PATH a new terminal of the person's has: their login shell's. None when the shell does
/// not answer within a few seconds. It asks the shell, which may take seconds: never on the
/// window's thread.
pub(crate) fn login_path() -> Option<String> {
    // A login shell may take seconds to start (a version manager's setup), and several callers
    // may ask at once: one asks, the others wait for its answer (the PATH read before, when there
    // is one, once they have waited a moment). The lock is held for the bookkeeping only, never
    // while the shell runs.
    let mut known = crate::lock(&KNOWN);
    let began = Instant::now();
    loop {
        if known.fresh() {
            return known.path();
        }
        if !known.asking {
            known.asking = true;
            break;
        }
        let most = if known.path().is_some() {
            STALE_WAIT
        } else {
            ASK_WITHIN
        };
        let left = most.saturating_sub(began.elapsed());
        if left.is_zero() {
            return known.path();
        }
        known = crate::wait_timeout(&ANSWERED, known, left);
    }
    drop(known);
    let asked = ask_login_shell();
    let mut known = crate::lock(&KNOWN);
    // A read that fails keeps what was read before.
    let before = known.path();
    let path = asked.or(before);
    known.read = Some((Instant::now(), path));
    known.asking = false;
    ANSWERED.notify_all();
    known.path()
}

fn ask_login_shell() -> Option<String> {
    let shell = crate::account::shell();
    let mut asked = Command::new(&shell);
    asked.args([
        "-l",
        "-i",
        "-c",
        &format!("printf '\\n{MARK}%s{MARK}\\n' \"$PATH\""),
    ]);
    let ran = within(asked, ASK_WITHIN).ok()?;
    ran.ok.then(|| path_in(&ran.out)).flatten()
}

/// The text between the last pair of marks in what a shell said.
fn path_in(said: &str) -> Option<String> {
    let (before, _) = said.rsplit_once(MARK)?;
    let (_, path) = before.rsplit_once(MARK)?;
    Some(path.to_string()).filter(|path| !path.is_empty())
}

/// A file of this run's own, made new (it never follows a link or takes over one that was there)
/// and for its owner only, under a name no other user can guess: the shared temporary directory
/// is another user's to write in too.
fn private_file() -> Result<(PathBuf, std::fs::File), String> {
    let path = std::env::temp_dir().join(format!("localix-code-run-{}", crate::token()));
    let file = std::fs::OpenOptions::new()
        .read(true)
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(&path)
        .map_err(|why| format!("could not make its temporary file ({why})"))?;
    Ok((path, file))
}

/// What `command` says, when it ends within `most`; one that does not is stopped. Its output
/// goes to a file, not a pipe: an interactive shell leaves helpers behind (a prompt's git
/// watcher) that would hold a pipe open long after the shell ended.
fn within(mut command: Command, most: Duration) -> Result<Ran, String> {
    let (path, out) = private_file()?;
    command.stdin(Stdio::null());
    let ran = within_file(&mut command, most, out);
    let _ = std::fs::remove_file(path);
    ran
}

/// What `command` writes to `out`, its errors after its output, when it ends within `most`.
fn within_file(command: &mut Command, most: Duration, out: std::fs::File) -> Result<Ran, String> {
    let made = |file: &std::fs::File| {
        file.try_clone()
            .map_err(|why| format!("could not make its temporary file ({why})"))
    };
    let err = made(&out)?;
    let said = made(&out)?;
    crate::fds::as_started(command);
    let mut child = command
        .stdout(out)
        .stderr(err)
        .spawn()
        .map_err(|why| format!("could not be started ({why})"))?;
    // The child is waited for here, by the one that holds it: stopped through the same handle when
    // it is late, so the process is reaped and its id is never signalled once it is free.
    let deadline = Instant::now() + most;
    let ok = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status.success(),
            Ok(None) if Instant::now() < deadline => crate::backoff(Duration::from_millis(5)),
            Ok(None) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("did not end within {}s", most.as_secs()));
            }
            Err(_) => break false,
        }
    };
    Ok(Ran {
        ok,
        out: read_back(said)?,
    })
}

/// What was written to `file`, read through the handle it was written by: not by a path again.
fn read_back(mut file: std::fs::File) -> Result<String, String> {
    let mut read = vec![];
    file.seek(SeekFrom::Start(0))
        .and_then(|_| std::io::BufReader::new(file).read_to_end(&mut read))
        .map_err(|why| format!("left no output to read ({why})"))?;
    Ok(String::from_utf8_lossy(&read).into_owned())
}

#[cfg(test)]
#[path = "shell_tests.rs"]
mod tests;
