//! The `settled` wait (`_ai.localix/terminals/wait`): how an agent that typed into a terminal
//! knows its program is done with what it was given, without a fixed sleep. It ends at the first
//! of, looked at in this order: the text it names shows more times than before ([`Until::Matched`]);
//! the program ended ([`Until::Exited`]); the shell said a command ended and has run nothing since
//! for [`TAKEN`] ([`Until::Finished`]); the program reads a line it does not show
//! ([`Until::Asking`], a password); with no text named, the output settled ([`Until::Settled`]):
//! still for [`SETTLE`], or a command at work quiet for [`SETTLE`] when it takes each key (an
//! editor, a prompt of its own) or for [`ASKED`] when it reads whole lines (it may be asking a
//! question), or nothing came at all for [`QUIET`]; else the time runs out ([`Until::Running`]
//! with a command at work and no text named, [`Until::Deadline`] otherwise; with no text named,
//! output still coming after [`QUIET`] is a deadline too).
//!
//! What it reads is the terminal's [`Pace`]: when its output last changed, the shell's marks
//! (commands ended, the last one's end) and how the terminal takes typing, which the system says
//! after output (never polled, E5; the last told is kept). A wait is weighed as each of these
//! changes and at one due moment of its own, the soonest at which the time alone could end it
//! (P1, E5): never on a clock of its own.

use std::time::Duration;

use localixd_contracts::time::Now;

use crate::io::Typing;

/// Output that stays still this long has settled.
pub(super) const SETTLE: Duration = Duration::from_millis(400);
/// A wait with nothing named to wait for ends after this much: settled, if no output came, else
/// still changing.
pub(super) const QUIET: Duration = Duration::from_millis(1500);
/// A command at work that reads whole lines and stays quiet this long may be asking one.
pub(super) const ASKED: Duration = Duration::from_secs(3);
/// A command's end is told once the shell has run nothing since for this long: a line typed
/// while a command ran is taken the moment that one ends, and the end then waited for is its own.
pub(super) const TAKEN: Duration = Duration::from_millis(40);

/// How a command the shell marked ended: its exit code when the shell gave one, how long it ran,
/// and when it ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct CommandEnd {
    pub(super) code: Option<i32>,
    pub(super) took_ms: u64,
    pub(super) at: Now,
}

/// What a terminal's settled waits read of it, kept as its program writes and its shell marks.
#[derive(Debug, Default)]
pub(super) struct Pace {
    /// How many reads of its output there were: the screen may have changed with each.
    pub(super) version: u64,
    /// When the last of them came.
    pub(super) changed_at: Now,
    /// How many commands the shell said ended.
    pub(super) ended: u64,
    /// The last of them.
    pub(super) last: Option<CommandEnd>,
    /// How many commands had ended when a client (any client) last typed, until a wait kept
    /// takes it: a wait with no input of its own waits for the answer to that input.
    pub(super) typed_at: Option<u64>,
    /// What a client last typed: the text waited for counts from there with `afterInput`.
    pub(super) typed: Option<Typed>,
    /// A settled wait was asked of this terminal: from then on what its screen shows as a
    /// client types is kept for the next one. A terminal no one waits on, a person's at a
    /// keyboard, never pays for it on a keystroke (V7).
    pub(super) asked: bool,
    /// How the terminal takes typing, as last told.
    pub(super) typing: Option<Typing>,
}

impl Pace {
    /// Its program wrote, at `now`.
    pub(super) fn output(&mut self, now: Now) {
        self.version = self.version.saturating_add(1);
        self.changed_at = now;
    }

    /// The shell said a command that started at `since` ended at `now`, with `code`.
    pub(super) fn command_ended(&mut self, since: Now, now: Now, code: Option<i32>) {
        self.ended = self.ended.saturating_add(1);
        let took_ms = now.as_millis().saturating_sub(since.as_millis());
        self.last = Some(CommandEnd {
            code,
            took_ms,
            at: now,
        });
    }

    /// A client typed `input`; `shown` reads its screen, once a settled wait was ever asked.
    pub(super) fn typed(&mut self, input: &[u8], shown: impl FnOnce() -> String) {
        self.typed_at = Some(self.ended);
        self.typed = Some(Typed {
            version: self.version,
            input: input.to_vec(),
            shown: self.asked.then(shown),
        });
    }

    /// How many times `needle` showed as a client last typed, with the input's own echo, from
    /// `now`, how many times it shows now; none when that is not known (nothing typed, or the
    /// screen not kept then and changed since), and the wait counts from now.
    pub(super) fn count_before_typed(&self, needle: &str, now: usize) -> Option<usize> {
        let typed = self.typed.as_ref()?;
        let shown = match &typed.shown {
            Some(shown) => count(shown, needle),
            // The screen is what it was as the client typed: no output came since.
            None if typed.version == self.version => now,
            None => return None,
        };
        Some(shown + count(&String::from_utf8_lossy(&typed.input), needle))
    }
}

/// What a client last typed into a terminal, for a settled wait on its answer.
#[derive(Debug)]
pub(super) struct Typed {
    /// The read of output it came after (`Pace::version`).
    version: u64,
    /// The bytes sent, whose echo is the input's own.
    input: Vec<u8>,
    /// The screen's text then, when a settled wait was asked of the terminal before.
    shown: Option<String>,
}

/// How many times `needle` is in `text`; an empty one never is.
pub(super) fn count(text: &str, needle: &str) -> usize {
    if needle.is_empty() {
        0
    } else {
        text.matches(needle).count()
    }
}

/// How a settled wait ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Until {
    Matched,
    Exited,
    Finished(CommandEnd),
    Settled,
    Asking,
    Running,
    Deadline,
}

/// One settled wait: the text it waits for, how many times it showed before, when it began and
/// what the terminal was then, and when its time runs out.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Settle {
    pub(super) needle: Option<String>,
    pub(super) before: usize,
    pub(super) start: Now,
    /// The output's version as it began.
    pub(super) first: u64,
    /// The commands ended as it began, or as a client last typed, whichever is fewer.
    pub(super) ended: u64,
    pub(super) deadline: Now,
}

/// What a settled wait reads of its terminal at a moment.
#[derive(Debug, Clone, Copy)]
pub(super) struct Seen<'a> {
    pub(super) now: Now,
    /// How many times its text shows on the screen now (0 with none named).
    pub(super) count: usize,
    pub(super) exited: bool,
    /// Since when the shell's command runs, while one does.
    pub(super) running: Option<Now>,
    pub(super) pace: &'a Pace,
}

impl Settle {
    /// How the wait ends at `seen.now`, or the soonest moment the time alone could end it.
    pub(super) fn weigh(&self, seen: Seen<'_>) -> Result<Until, Now> {
        let (now, pace) = (seen.now, seen.pace);
        if self.needle.is_some() && seen.count > self.before {
            return Ok(Until::Matched);
        }
        if seen.exited {
            return Ok(Until::Exited);
        }
        let taken = pace.last.filter(|last| {
            pace.ended > self.ended && seen.running.is_none() && now >= last.at.after(TAKEN)
        });
        if let Some(last) = taken {
            return Ok(Until::Finished(last));
        }
        let idle =
            Duration::from_millis(now.as_millis().saturating_sub(pace.changed_at.as_millis()));
        let since = Duration::from_millis(now.as_millis().saturating_sub(self.start.as_millis()));
        let moved = pace.version != self.first;
        let running = seen.running.is_some();
        // How the terminal takes typing is read once it has been quiet since the wait began.
        let typing = pace.typing.filter(|_| idle >= SETTLE && since >= SETTLE);
        if typing.is_some_and(Typing::hidden) {
            return Ok(Until::Asking);
        }
        if pace.ended > self.ended {
            // A command just ended: it is told once the shell is seen to run nothing more.
        } else if self.needle.is_none() && running {
            let quiet = typing.map(|typing| if typing.by_line { ASKED } else { SETTLE });
            if quiet.is_some_and(|quiet| idle >= quiet && since >= quiet) {
                return Ok(Until::Settled);
            }
        } else if self.needle.is_none() {
            if moved && idle >= SETTLE {
                return Ok(Until::Settled);
            }
            if since >= QUIET {
                return Ok(if moved {
                    Until::Deadline
                } else {
                    Until::Settled
                });
            }
        }
        if now >= self.deadline {
            return Ok(match (&self.needle, running) {
                (None, true) => Until::Running,
                _ => Until::Deadline,
            });
        }
        Err(self.due(now, pace))
    }

    /// The soonest moment after `now` at which the time alone could end the wait: each moment a
    /// rule above turns on, the deadline the last of them.
    fn due(&self, now: Now, pace: &Pace) -> Now {
        let quiet_from = pace.changed_at.max(self.start);
        let moments = [
            pace.last.map(|last| last.at.after(TAKEN)),
            Some(quiet_from.after(SETTLE)),
            Some(quiet_from.after(ASKED)),
            Some(pace.changed_at.after(SETTLE)),
            Some(self.start.after(QUIET)),
        ];
        (moments.into_iter().flatten())
            .filter(|at| *at > now)
            .fold(self.deadline, Now::min)
    }
}

#[cfg(test)]
#[path = "settle_tests.rs"]
mod tests;
