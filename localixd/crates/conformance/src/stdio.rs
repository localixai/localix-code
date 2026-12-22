//! A child spoken to as ACP is spoken on stdio, one JSON message per line: its stdout read on a
//! thread of its own into a bounded channel, so every wait for a message is a wait on the channel
//! with one deadline, never a poll; and its end, by closing its stdin as a client ends `acp`, or
//! by a kill when it has not exited by a deadline.

use crate::Failure;
use crate::ending::{ended_within, thread};
use std::io::{BufRead, BufReader};
use std::process::{Child, ChildStdin, ChildStdout};
use std::sync::mpsc::{Receiver, sync_channel};
use std::time::Duration;

/// How many lines may wait unread before the reader waits too.
const UNREAD: usize = 4096;

/// The lines `stdout` writes, as they come; the channel closes when it ends.
///
/// # Errors
/// A [`Failure`] when the reader thread cannot start.
pub(crate) fn lines_of(stdout: ChildStdout) -> Result<Receiver<String>, Failure> {
    let (send, lines) = sync_channel(UNREAD);
    thread("daemon-stdout", move || {
        for line in BufReader::new(stdout).lines() {
            let Ok(line) = line else { break };
            if send.send(line).is_err() {
                break;
            }
        }
    })?;
    Ok(lines)
}

/// Ends `child` as a client ends `acp`: its stdin closed, then a wait of at most `within` for it
/// to exit, and a kill after. Whether it exited by itself.
pub(crate) fn stop(child: Child, stdin: Option<ChildStdin>, within: Duration) -> bool {
    drop(stdin);
    ended_within(child, within, |mut child| child.wait()).is_some()
}
