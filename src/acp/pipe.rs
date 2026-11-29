//! The pipe to `localixd acp`: a child whose stdin and stdout carry ACP, one JSON message per
//! line. Its stderr is acpui's own, so its log shows where acpui was started.

use std::ffi::OsStr;
use std::io::{BufRead as _, BufReader, Write as _};
use std::path::Path;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::Mutex;

use crate::lock;

/// What the child says.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Said {
    /// One message, already checked to be JSON and written again on one line.
    Message(String),
    /// Its stdout ended: the child is gone, or about to be.
    Closed,
}

/// A running `localixd acp`, ended when this is dropped.
pub(crate) struct Pipe {
    child: Mutex<Child>,
    stdin: Mutex<Option<ChildStdin>>,
}

impl Pipe {
    /// Starts `<program> acp` in `folder`, with `path` as its `PATH` where it is known (the
    /// person's login shell's: the agents localixd starts are found where the person's shell finds
    /// them, not on the app's own system-only `PATH`); `heard` is called from a thread of its own
    /// for every message, then once with [`Said::Closed`].
    pub(crate) fn start(
        program: &OsStr,
        folder: &Path,
        path: Option<&OsStr>,
        heard: impl Fn(Said) + Send + 'static,
    ) -> std::io::Result<Self> {
        let mut command = Command::new(program);
        if let Some(path) = path {
            command.env("PATH", path);
        }
        let mut child = command
            .arg("acp")
            .current_dir(folder)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit())
            .spawn()?;
        let stdin = child.stdin.take();
        let Some(stdout) = child.stdout.take() else {
            let _ = child.kill();
            return Err(std::io::Error::other("localixd has no stdout"));
        };
        let reader = std::thread::Builder::new()
            .name("acp-read".to_owned())
            .spawn(move || {
                for line in BufReader::new(stdout).lines() {
                    let Ok(line) = line else { break };
                    if let Some(message) = checked(&line) {
                        heard(Said::Message(message));
                    }
                }
                heard(Said::Closed);
            });
        if let Err(error) = reader {
            let _ = child.kill();
            let _ = child.wait();
            return Err(error);
        }
        Ok(Self {
            child: Mutex::new(child),
            stdin: Mutex::new(stdin),
        })
    }

    /// Sends one message from the page: it must be JSON, and goes out on one line.
    pub(crate) fn send(&self, message: &str) -> std::io::Result<()> {
        let line = checked(message).ok_or_else(|| std::io::Error::other("not a JSON message"))?;
        let mut stdin = lock(&self.stdin);
        let pipe = stdin
            .as_mut()
            .ok_or_else(|| std::io::Error::other("localixd has gone"))?;
        pipe.write_all(line.as_bytes())?;
        pipe.write_all(b"\n")?;
        pipe.flush()
    }
}

impl Drop for Pipe {
    fn drop(&mut self) {
        // Its stdin closed is the end ACP knows; a kill makes sure.
        drop(lock(&self.stdin).take());
        let mut child = lock(&self.child);
        let _ = child.kill();
        let _ = child.wait();
    }
}

/// `text` as one line of JSON, or `None` when it is not JSON: nothing else is passed on, so the
/// page is given only values, never code.
pub(crate) fn checked(text: &str) -> Option<String> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return None;
    }
    let value: serde_json::Value = serde_json::from_str(trimmed).ok()?;
    serde_json::to_string(&value).ok()
}

#[cfg(test)]
#[path = "pipe_tests.rs"]
mod tests;
