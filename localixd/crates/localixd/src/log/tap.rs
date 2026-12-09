//! The log's lines as they are written, for `_ai.localix/daemon/logs/follow`: while the core says
//! some connection follows ([`Tap::follow`]), each line the logger writes is also put, as written
//! (redacted), into a bounded channel the shell forwards to the core as `Input::Logged` (S6). A
//! line never waits for room: when the channel is full it is counted as missed and the writer goes
//! on, so a log nobody reads fast enough never slows the daemon (P2: a log never stops anything).
//! The channel's other end is the shell's alone ([`Following`]).
//! Event-driven both ways: no line is read back from the file, and nothing is put while nobody
//! follows.

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

use localixd_core::Input;
use tokio::sync::mpsc;

use crate::adapters::Mailbox;
use crate::shell::Mail;

/// How many written lines wait for the core at most; past it they are missed.
const WAITING: usize = 1024;

/// How many lines go to the core in one input at most.
const BATCH: usize = 256;

/// The logger's side of the follow.
#[derive(Debug)]
pub struct Tap {
    on: AtomicBool,
    missed: AtomicU64,
    lines: mpsc::Sender<String>,
}

/// The shell's side: the lines put, forwarded to the core ([`Following::forward`]).
#[derive(Debug)]
pub struct Following {
    tap: &'static Tap,
    lines: mpsc::Receiver<String>,
}

impl Tap {
    /// A tap that puts nothing until it is told someone follows, made once for the process, and
    /// its other end.
    pub(super) fn kept() -> (&'static Self, Following) {
        let (lines, receiver) = mpsc::channel(WAITING);
        let tap = Box::leak(Box::new(Self {
            on: AtomicBool::new(false),
            missed: AtomicU64::new(0),
            lines,
        }));
        let following = Following {
            tap,
            lines: receiver,
        };
        (tap, following)
    }

    /// Puts each line written from now on (true), or none (false).
    pub fn follow(&self, on: bool) {
        self.on.store(on, Ordering::Relaxed);
    }

    /// A line as written, without its line end, when someone follows.
    pub(super) fn put(&self, line: &str) {
        if !self.on.load(Ordering::Relaxed) {
            return;
        }
        if self.lines.try_send(line.to_owned()).is_err() {
            self.missed.fetch_add(1, Ordering::Relaxed);
        }
    }
}

impl Following {
    /// Forwards the lines put to the core through `mailbox`, as many as wait in one input, until
    /// the daemon ends.
    pub async fn forward(mut self, mailbox: Mailbox) {
        while let Some(first) = self.lines.recv().await {
            let mut lines = vec![first];
            while lines.len() < BATCH {
                let Ok(line) = self.lines.try_recv() else {
                    break;
                };
                lines.push(line);
            }
            let missed = self.tap.missed.swap(0, Ordering::Relaxed);
            let input = Input::Logged { lines, missed };
            if mailbox.send(Mail::Input(input)).await.is_err() {
                return;
            }
        }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, reason = "test code")]
mod tests {
    use super::*;

    #[tokio::test]
    async fn lines_are_put_only_while_followed_and_counted_when_no_room_is_left() {
        let (tap, following) = Tap::kept();
        tap.put("unfollowed");
        tap.follow(true);
        for n in 0..WAITING + 3 {
            tap.put(&n.to_string());
        }
        let (send, mut mail) = mpsc::channel(4);
        let forwarding = tokio::spawn(following.forward(send));
        let Some(Mail::Input(Input::Logged { lines, missed })) = mail.recv().await else {
            panic!("no lines forwarded");
        };
        assert_eq!(lines.first().map(String::as_str), Some("0"));
        assert_eq!(lines.len(), BATCH);
        assert_eq!(missed, 3);
        forwarding.abort();
    }
}
