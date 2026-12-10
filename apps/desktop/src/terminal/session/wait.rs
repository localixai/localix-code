//! Waits on a terminal. What an agent waits for after it typed is weighed by localixd
//! (`terminals/wait`, `{"kind":"settled"}`): its text, the program's end, the shell's command
//! done, a line read unshown, the output settled; the session asks and reads the answer. The
//! shell's own steps (a prompt, a command's end) are waited for on the session's condition
//! variable, woken by each step the daemon tells, never by asking it again.

use std::fmt::Write as _;
use std::time::{Duration, Instant};

use super::{Ended, Session, Since, Until};
use crate::terminal::daemon::client::ANSWER_MOST;
use crate::terminal::daemon::{params, wire};

/// The most history an opening's wait reads for its text: what the daemon gives in one read.
const HISTORY_MOST: usize = 10_000;

/// What the screen read says under it while the program reads a line it does not show.
pub(super) const ASKING_NOTE: &str =
    "\n(the program is asking for hidden input: a password, most likely)";

impl Session {
    /// Waits, as localixd weighs it, for `needle` to show once more than it did at `since`
    /// (the input's own echo with it, after typing), for the program to end, its shell to say
    /// the command ended, the program to read a line it does not show, or the output to settle;
    /// at most `most`. A daemon that cannot be asked is a wait that ran out, or the program's end
    /// where the session heard it.
    pub fn wait(&self, needle: Option<&str>, since: Since, most: Duration) -> Until {
        let needle = needle.filter(|needle| !needle.is_empty());
        // Since the start, the history is read before and after the daemon's wait: its output
        // may have come before the wait began, or while it was on its way.
        let shown = || needle.is_some_and(|needle| self.last_lines(HISTORY_MOST).contains(needle));
        if since == Since::Opened && shown() {
            return Until::Matched;
        }
        let asked = params::settled(&self.id, needle, since == Since::Typed, most);
        let answer = self.client.ask(wire::WAIT, &asked, most + ANSWER_MOST);
        let read = answer.and_then(|answer| {
            serde_json::from_value::<wire::types::TerminalsWaitResult>(answer)
                .map_err(|why| why.to_string())
        });
        let until = match read {
            Ok(result) => until(&result),
            Err(why) if self.ended() => {
                log::info!("a wait on an ended terminal: {why}");
                Until::Exited
            }
            Err(why) => {
                log::warn!("localixd did not answer a wait: {why}");
                Until::Deadline
            }
        };
        if since == Since::Opened && until != Until::Matched && shown() {
            return Until::Matched;
        }
        until
    }

    /// Wait for the shell to say its prompt is ready for a line, at most `most`: whether it did.
    /// A shell that marks nothing never does.
    pub fn wait_prompt(&self, most: Duration) -> bool {
        self.wait_prompt_after(0, most)
    }

    /// How many prompts the shell said it shows.
    pub fn prompts(&self) -> u64 {
        self.shared.lock().shell.prompts()
    }

    /// Wait for the shell to say a prompt is ready once more than `after` were, at most `most`:
    /// whether it did.
    pub fn wait_prompt_after(&self, after: u64, most: Duration) -> bool {
        let deadline = Instant::now() + most;
        let mut state = self.shared.lock();
        loop {
            if state.shell.prompts() > after {
                return true;
            }
            let left = deadline.saturating_duration_since(Instant::now());
            if state.ended || left.is_zero() {
                return false;
            }
            state = crate::wait_timeout(&self.shared.wake, state, left);
        }
    }

    /// How many commands the shell said ended.
    pub fn commands_ended(&self) -> u64 {
        self.shared.lock().shell.ended().0
    }

    /// Wait for a command to end once more than `after` have (the shell's step), at most
    /// `most`: how it ended; none when no command ended in time, or the shell itself did.
    pub fn wait_command_end(&self, after: u64, most: Duration) -> Option<Ended> {
        let deadline = Instant::now() + most;
        let mut state = self.shared.lock();
        loop {
            if let (count, Some(ended)) = state.shell.ended()
                && count > after
            {
                return Some(ended);
            }
            let left = deadline.saturating_duration_since(Instant::now());
            if state.ended || left.is_zero() {
                return None;
            }
            state = crate::wait_timeout(&self.shared.wake, state, left);
        }
    }
}

/// The wait's end as the daemon said it (`until`); an answer that names none, by `met`.
fn until(result: &wire::types::TerminalsWaitResult) -> Until {
    let number = |n: Option<&wire::Integer>| n.and_then(wire::Integer::as_i64);
    match result.until.as_deref() {
        Some("matched") => Until::Matched,
        Some("exited") => Until::Exited,
        Some("finished") => Until::Finished(Ended {
            code: number(result.exit.as_ref()).and_then(|code| i32::try_from(code).ok()),
            took: Duration::from_millis(
                number(result.took_ms.as_ref())
                    .and_then(|ms| u64::try_from(ms).ok())
                    .unwrap_or(0),
            ),
        }),
        Some("asking") => Until::Asking,
        Some("settled") => Until::Settled,
        Some("running") => Until::Running,
        Some("deadline") => Until::Deadline,
        _ if result.met => Until::Settled,
        _ => Until::Deadline,
    }
}

impl Until {
    /// A wait for text that ended any other way than with the text: it did not hold.
    pub fn missed(self, wanted: Option<&str>) -> bool {
        wanted.is_some() && self != Self::Matched
    }

    /// How the wait ended, in words: for `wanted`, the text waited for, within `most`.
    pub fn said(self, wanted: Option<&str>, most: Duration) -> String {
        match (self, wanted) {
            (Self::Matched, Some(wanted)) => format!("\"{wanted}\" showed."),
            (Self::Matched | Self::Settled, _) => "The output settled.".into(),
            (Self::Deadline, Some(wanted)) => format!(
                "\"{wanted}\" did not show within {}s: the program may still be working; wait again (`wait_for`, `yield_ms`) or read the screen.",
                most.as_secs()
            ),
            (Self::Deadline, None) => {
                "Still changing: wait again (`wait_for`, `yield_ms`) or read the screen.".into()
            }
            (Self::Running, _) => format!(
                "The command is still running after {}s: wait again (`wait_for`, `yield_ms`), or read the screen.",
                most.as_secs()
            ),
            (Self::Exited, _) => "The program ended.".into(),
            (Self::Finished(ended), wanted) => {
                let mut said = String::from("The command ended");
                if let Some(code) = ended.code {
                    let _ = write!(said, " with exit code {code}");
                }
                let _ = write!(said, " after {:.1}s", ended.took.as_secs_f64());
                match wanted {
                    Some(wanted) => format!("{said}; \"{wanted}\" did not show."),
                    None => format!("{said}."),
                }
            }
            (Self::Asking, _) => "The program is asking for hidden input (a password, most likely) and goes on only once it is typed: `ask` the person.".into(),
        }
    }
}

#[cfg(test)]
#[path = "wait_tests.rs"]
mod tests;
