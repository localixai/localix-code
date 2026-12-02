//! The pipe to `localixd acp`: a child whose stdin and stdout carry ACP, one JSON message per
//! line. Its stderr is the app's own, so its log shows where the app was started.
//!
//! Each end has a thread of its own. The reader reads bytes as they come, so output that is no
//! text never stops it, and hands on every message one read brought as one batch, in order; as
//! the child's output ends it waits for the child, holding no lock, and says how it ended: `acp`
//! ending 0 is an end on purpose (its daemon retired after an update, or was stopped), anything
//! else a failure. The writer takes
//! the page's messages from a bounded queue, so a localixd that reads nothing never holds the
//! one who sends: past the queue a send is refused at once.

use std::ffi::OsStr;
use std::io::{ErrorKind, Write as _};
use std::path::Path;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{Receiver, SyncSender, TrySendError, sync_channel};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use crate::lock;

/// The page's messages that wait for localixd to read them: more than a person sends at once.
pub(super) const WAITING: usize = 64;
/// The longest line read from localixd; one longer is dropped whole, with a line in the log.
const LINE_MOST: usize = 16 << 20;
/// How much one read takes at most.
const READ: usize = 64 << 10;

/// What the child says.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Said {
    /// The messages one read brought, in order, each checked to be JSON and as it was written.
    Messages(Vec<String>),
    /// Its stdout ended and the child is gone: `clean` when it ended 0, on purpose.
    Closed { clean: bool },
}

/// A running `localixd acp`, ended when this is dropped.
pub(crate) struct Pipe {
    /// The child until one end takes it: the reader as its output ends, or this as it drops.
    child: Arc<Mutex<Option<Child>>>,
    /// Its process id, kept to name it after it is gone.
    #[cfg(test)]
    pid: u32,
    /// The writer's queue; none once this is dropped, which ends the writer and closes stdin.
    to_write: Option<SyncSender<String>>,
}

impl Pipe {
    /// Starts `<program> acp` in `folder`, with `path` as its `PATH` where it is known (the
    /// person's login shell's: the agents localixd starts are found where the person's shell finds
    /// them, not on the app's own system-only `PATH`); `heard` is called from a thread of its own
    /// for every read that brought messages, then once with [`Said::Closed`] as it ended.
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
        command
            .arg("acp")
            .current_dir(folder)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit());
        let mut child = spawn_when_free(&mut command)?;
        let (Some(stdin), Some(stdout)) = (child.stdin.take(), child.stdout.take()) else {
            end(&mut child);
            return Err(std::io::Error::other("localixd has no stdin or stdout"));
        };
        #[cfg(test)]
        let pid = child.id();
        let child = Arc::new(Mutex::new(Some(child)));
        let (to_write, writes) = sync_channel::<String>(WAITING);
        let writer = std::thread::Builder::new()
            .name("acp-write".to_owned())
            .spawn(move || write(stdin, &writes));
        let ending = Arc::clone(&child);
        let reader = writer.and_then(|_| {
            std::thread::Builder::new()
                .name("acp-read".to_owned())
                .spawn(move || {
                    read(stdout, &heard);
                    // Its output ended as it does: waited for with no lock held, so a drop
                    // meanwhile never waits on it. Taken by the drop first, it was ended there.
                    let left = lock(&ending).take();
                    let clean = left
                        .is_some_and(|mut child| child.wait().is_ok_and(|status| status.success()));
                    heard(Said::Closed { clean });
                })
        });
        if let Err(error) = reader {
            let left = lock(&child).take();
            if let Some(mut child) = left {
                end(&mut child);
            }
            return Err(error);
        }
        Ok(Self {
            child,
            #[cfg(test)]
            pid,
            to_write: Some(to_write),
        })
    }

    /// Sends one message from the page: it must be JSON, and goes out on one line. Refused when
    /// localixd has gone, or has not read what waits already.
    pub(crate) fn send(&self, message: &str) -> std::io::Result<()> {
        let line = checked(message).ok_or_else(|| std::io::Error::other("not a JSON message"))?;
        let queue = (self.to_write.as_ref()).ok_or_else(|| std::io::Error::other("ended"))?;
        queue.try_send(line).map_err(|refused| match refused {
            TrySendError::Full(_) => std::io::Error::other("localixd reads nothing: dropped"),
            TrySendError::Disconnected(_) => std::io::Error::other("localixd has gone"),
        })
    }

    /// The child's process id.
    #[cfg(test)]
    pub(crate) fn id(&self) -> u32 {
        self.pid
    }
}

impl Drop for Pipe {
    fn drop(&mut self) {
        // Its stdin closed is the end ACP knows (the writer ends with its queue); a kill makes sure.
        // The child is taken first: a child that ends on that EOF before the kill is still one the
        // drop ended, never a clean end the reader could take for its own.
        let left = lock(&self.child).take();
        drop(self.to_write.take());
        if let Some(mut child) = left {
            end(&mut child);
        }
    }
}

/// Started, again while the program is "busy" (for half a second at most): a copy of localixd just
/// written (installed, updated) stays open for writing in any process forked meanwhile (a
/// terminal, a test beside this one) until that process execs, and Linux refuses to run it then.
fn spawn_when_free(command: &mut Command) -> std::io::Result<Child> {
    let mut tries = 0;
    loop {
        match command.spawn() {
            Err(e) if e.kind() == ErrorKind::ExecutableFileBusy && tries < 50 => tries += 1,
            started => return started,
        }
        #[expect(
            clippy::disallowed_methods,
            reason = "a backoff: no event says the fork has exec'd"
        )]
        std::thread::sleep(Duration::from_millis(10));
    }
}

/// The child ended and waited for. Once waited for, a kill sends nothing: its id may be another's.
fn end(child: &mut Child) {
    let _ = child.kill();
    let _ = child.wait();
}

/// The writer: each message the page sent, on a line of its own, until the queue ends or
/// localixd stops reading.
fn write(mut stdin: ChildStdin, writes: &Receiver<String>) {
    for line in writes {
        let written = (stdin.write_all(line.as_bytes()))
            .and_then(|()| stdin.write_all(b"\n"))
            .and_then(|()| stdin.flush());
        if let Err(why) = written {
            log::warn!("localixd takes no more: {why}");
            return;
        }
    }
}

/// The reader: what localixd writes, read as bytes until it ends.
fn read(mut stdout: impl std::io::Read, heard: &impl Fn(Said)) {
    let mut lines = Lines::new(LINE_MOST);
    let mut buffer = vec![0; READ];
    loop {
        match stdout.read(&mut buffer) {
            Ok(0) => break,
            Ok(n) => {
                let messages = lines.feed(buffer.get(..n).unwrap_or_default());
                if !messages.is_empty() {
                    heard(Said::Messages(messages));
                }
            }
            Err(why) if why.kind() == ErrorKind::Interrupted => {}
            Err(why) => {
                log::warn!("localixd's output: {why}");
                break;
            }
        }
    }
    if let Some(last) = lines.end() {
        heard(Said::Messages(vec![last]));
    }
}

/// Bytes cut into lines, each a message when it is JSON; a line past `most` bytes is dropped
/// whole, up to its end.
pub(super) struct Lines {
    pending: Vec<u8>,
    most: usize,
    /// The line being read is past `most`: the rest of it goes too.
    over: bool,
}

impl Lines {
    pub(super) fn new(most: usize) -> Self {
        Self {
            pending: Vec::new(),
            most,
            over: false,
        }
    }

    /// The messages the lines `bytes` ends bring, in order; what follows the last line's end
    /// waits for the next.
    pub(super) fn feed(&mut self, bytes: &[u8]) -> Vec<String> {
        let mut messages = Vec::new();
        let mut rest = bytes;
        while let Some(at) = rest.iter().position(|byte| *byte == b'\n') {
            let (line, after) = rest.split_at(at);
            rest = after.get(1..).unwrap_or_default();
            if std::mem::take(&mut self.over) {
                continue;
            }
            let whole: &[u8] = if self.pending.is_empty() {
                line
            } else {
                self.pending.extend_from_slice(line);
                &self.pending
            };
            if !self.too_long(whole.len()) {
                messages.extend(message(whole));
            }
            self.pending.clear();
            self.pending.shrink_to(READ);
        }
        if !self.over {
            self.pending.extend_from_slice(rest);
            if self.too_long(self.pending.len()) {
                self.pending = Vec::new();
                self.over = true;
            }
        }
        messages
    }

    /// The last line, which no line's end followed.
    pub(super) fn end(&mut self) -> Option<String> {
        let last = std::mem::take(&mut self.pending);
        (!self.over).then(|| message(&last)).flatten()
    }

    /// Whether a line of `length` bytes is past the most, said in the log when it is.
    fn too_long(&self, length: usize) -> bool {
        let over = length > self.most;
        if over {
            log::warn!("a line of localixd's past {} bytes was dropped", self.most);
        }
        over
    }
}

/// Line `bytes` as a message: its text (what is no text in it replaced), when that is JSON.
fn message(bytes: &[u8]) -> Option<String> {
    checked(&String::from_utf8_lossy(bytes))
}

/// `text` as one line of JSON, or `None` when it is not one JSON value: nothing else is passed
/// on, so the page is given only values, never code. Checked once; one already on a line goes as
/// it was written, and only one over several lines is written again.
pub(crate) fn checked(text: &str) -> Option<String> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return None;
    }
    if trimmed.contains(['\n', '\r']) {
        let value: serde_json::Value = serde_json::from_str(trimmed).ok()?;
        return serde_json::to_string(&value).ok();
    }
    serde_json::from_str::<serde::de::IgnoredAny>(trimmed).ok()?;
    Some(trimmed.to_owned())
}

#[cfg(test)]
#[path = "pipe_tests.rs"]
mod tests;
