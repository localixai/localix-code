//! What a call types into a session (`Session::type_in`): its text and the keys it names, told
//! to the daemon as the contract names them and answered once the daemon took them, so an agent
//! hears when they were not. The window's own keys and pastes go by the view (`surface.rs`).

use super::super::daemon::client::ANSWER_MOST;
use super::super::daemon::keys::{NAMES, named};
use super::super::daemon::params;
use super::super::daemon::wire::{self, TerminalInput};
use super::{Session, nap};

impl Session {
    /// Type `input` (a line break is Enter; lines are one paste, which a program that takes
    /// pastes is told is one), then press `keys` one at a time. A key that does not exist is
    /// refused before anything is typed.
    ///
    /// # Errors
    /// A key no key has, or why the daemon did not take the input.
    pub fn type_in(&self, input: &str, names: &[String]) -> Result<(), String> {
        let mut pressed = Vec::new();
        for name in names {
            pressed.push(named(name).ok_or_else(|| format!("no key called `{name}`: {NAMES}"))?);
        }
        self.shared.lock().shell.typed_in(false);
        let (mut first, mut after) = typed(input);
        after.extend(pressed);
        if first.is_empty() || after.is_empty() {
            first.extend(after);
            return self.send(first);
        }
        // Text followed at once by Enter is taken for a paste.
        self.send(first)?;
        nap(30);
        self.send(after)
    }

    /// `events` told to the daemon, answered once it took them.
    fn send(&self, events: Vec<TerminalInput>) -> Result<(), String> {
        if events.is_empty() {
            return Ok(());
        }
        let asked = params::input(&self.id, events);
        let taken = self.client.refusable(wire::INPUT, &asked, ANSWER_MOST);
        taken.map(drop).map_err(|refused| refused.to_string())
    }
}

/// `input` as it is typed: its text, then the Enter keys that end it. One line goes as typed,
/// its Enter with it; lines go as one paste, which the daemon tells a program that takes pastes
/// is one, and the Enters after it on their own, so the last line is sent and not only pasted.
fn typed(input: &str) -> (Vec<TerminalInput>, Vec<TerminalInput>) {
    let text = input.replace("\r\n", "\r").replace('\n', "\r");
    if text.is_empty() {
        return (vec![], vec![]);
    }
    let body = text.trim_end_matches('\r');
    if !body.contains('\r') {
        return (vec![wire::typed(&text)], vec![]);
    }
    let enter = || wire::pressed("Enter", None, None, false);
    let enters = (0..text.len() - body.len()).map(|_| enter()).collect();
    (vec![wire::pasted(body)], enters)
}

#[cfg(test)]
#[path = "input_tests.rs"]
mod tests;
