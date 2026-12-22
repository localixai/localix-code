//! `_ai.localix/terminals/wait`: a caller waits for something in an open terminal, a text on its
//! screen, its shell's next prompt or the end of its next command (by the shell's marks,
//! `said.rs`), its program's end, or its program done with what it was typed (`settled`,
//! `settle.rs`). Each wait is answered once: `met` when it comes (looked for when it is asked,
//! then after each read of the program's output or as its shell steps), unmet when its own
//! deadline comes (one due moment per wait, disarmed when it is answered sooner, E5; a settled
//! wait's moment is the soonest the time alone could end it, moved as the terminal changes) or
//! when the program ends first. A caller that goes away is answered nothing and its waits go; one
//! whose grant comes to deny it the terminal is refused at once (S1), so none is answered from a
//! terminal its device may not reach.
//! Bounded (S6): at most [`WAITS`] on a terminal at once.

use std::time::Duration;

use localixd_contracts::ext::terminal_events::TerminalStepKind;
use localixd_contracts::ext::terminal_read::{
    TerminalWaitFor, TerminalWaitUntil, TerminalsWaitParams, TerminalsWaitResult,
};
use localixd_contracts::wire::{Count, Open, SafeInt};

use super::regrant::refused;
use super::settle::{self, Settle};
use super::settling::exited_answer;
use super::terminal::{Life, Terminal};
use super::{Due, Terminals, invalid};
use crate::machine::{self, Caller};
use crate::{ConnId, World};

/// The most waits a terminal holds at once.
pub(super) const WAITS: usize = 64;

/// What a wait waits for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum Until {
    Text(String),
    Prompt,
    CommandEnded,
    Exited,
    Settled(Box<Settle>),
}

/// A wait's answer: whether it came, the exit it says, and how a settled one ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct Answer {
    pub(super) met: bool,
    pub(super) exit: Option<SafeInt>,
    pub(super) until: Option<settle::Until>,
}

impl Answer {
    pub(super) const fn plain(met: bool, exit: Option<SafeInt>) -> Self {
        Self {
            met,
            exit,
            until: None,
        }
    }
}

/// One wait not yet answered: its deadline's key, who asked and what for.
#[derive(Debug)]
pub(super) struct Wait {
    pub(super) key: u64,
    pub(super) from: Caller,
    pub(super) until: Until,
}

/// A terminal's waits not yet answered, oldest first.
#[derive(Debug, Default)]
pub(super) struct Waits(pub(super) Vec<Wait>);

impl Terminals {
    /// `wait` on the open terminal at `at`: answered at once when what it waits for is there or
    /// can no longer come, else kept with its deadline armed.
    pub(super) fn wait(
        &mut self,
        world: &mut World,
        from: Caller,
        at: usize,
        params: TerminalsWaitParams,
    ) {
        let Some(terminal) = self.open.get_mut(at) else {
            return;
        };
        let deadline = world
            .now()
            .after(Duration::from_millis(params.timeout_ms.get()));
        let until = match params.until {
            TerminalWaitFor::Text { text } => Until::Text(text.as_str().to_owned()),
            TerminalWaitFor::Prompt => Until::Prompt,
            TerminalWaitFor::CommandEnded => Until::CommandEnded,
            TerminalWaitFor::Exited => Until::Exited,
            TerminalWaitFor::Settled { text, after_input } => {
                let needle = text.map(|text| text.as_str().to_owned());
                let wait = terminal.settle_from(world.now(), needle, after_input, deadline);
                Until::Settled(Box::new(wait))
            }
        };
        // A settled wait is weighed again at its own moment, the soonest the time could end it.
        let mut due = deadline;
        let now = match (&terminal.life, &until) {
            (Life::Ended(ended), Until::Exited) => {
                Some(Answer::plain(true, ended.code.map(SafeInt::from)))
            }
            (Life::Ended(_) | Life::Closing, Until::Settled(wait)) => {
                Some(exited_answer(wait, &terminal.life))
            }
            (Life::Ended(_) | Life::Closing, _) => Some(Answer::plain(false, None)),
            (Life::Running, Until::Text(text)) => {
                terminal.shows(text).then_some(Answer::plain(true, None))
            }
            (Life::Running, Until::Settled(wait)) => match terminal.weigh(world, wait) {
                Ok(now) => {
                    terminal.settle_taken();
                    Some(now)
                }
                Err(moment) => {
                    due = moment;
                    None
                }
            },
            (Life::Running, Until::Prompt | Until::CommandEnded | Until::Exited) => None,
        };
        if let Some(now) = now {
            return answer(world, from, now);
        }
        if terminal.waits.0.len() >= WAITS {
            let reason = format!("at most {WAITS} waits on a terminal at once");
            let error = invalid(&params.terminal_id, &reason);
            return world.answer(from.conn, from.req, Err(error));
        }
        self.waited = self.waited.saturating_add(1);
        let key = self.waited;
        if matches!(until, Until::Settled(_)) {
            terminal.settle_taken();
        }
        world.arm(due, machine::Due::Terminals(Due::Wait(key)));
        terminal.waits.0.push(Wait { key, from, until });
    }

    /// The wait `key`'s moment came: a settled one is weighed, any other is answered unmet.
    pub(super) fn wait_due(&mut self, world: &mut World, key: u64) {
        for terminal in &mut self.open {
            if let Some(at) = terminal.waits.0.iter().position(|wait| wait.key == key) {
                if matches!(
                    terminal.waits.0.get(at),
                    Some(Wait {
                        until: Until::Settled(_),
                        ..
                    })
                ) {
                    return terminal.settle(world);
                }
                let wait = terminal.waits.0.remove(at);
                return answer(world, wait.from, Answer::plain(false, None));
            }
        }
    }
}

impl Terminal {
    /// Its program wrote: the waits for a text now on its screen are met.
    pub(super) fn met_by_screen(&mut self, world: &mut World) {
        let for_text = |wait: &Wait| matches!(wait.until, Until::Text(_));
        if !self.waits.0.iter().any(for_text) {
            return;
        }
        let screen = self.searched();
        self.answer_where(world, |until| {
            let met = matches!(until, Until::Text(text) if screen.contains(text));
            met.then_some(Answer::plain(true, None))
        });
    }

    /// Its shell stepped: the waits for that step are met, a command's end with its status.
    pub(super) fn met_by_step(
        &mut self,
        world: &mut World,
        kind: TerminalStepKind,
        exit: Option<SafeInt>,
    ) {
        let step = match kind {
            TerminalStepKind::Prompt => Until::Prompt,
            TerminalStepKind::CommandEnded => Until::CommandEnded,
            TerminalStepKind::CommandStarted => return,
        };
        self.answer_where(world, |until| {
            (*until == step).then_some(Answer::plain(true, exit))
        });
    }

    /// Its program ended: a wait for that is met with its exit code, and a settled one that named
    /// no text; every other is not.
    pub(super) fn waits_end(&mut self, world: &mut World) {
        let Life::Ended(ended) = &self.life else {
            return;
        };
        let exit = ended.code.map(SafeInt::from);
        let life = self.life.clone();
        self.answer_where(world, |until| match until {
            Until::Exited => Some(Answer::plain(true, exit)),
            Until::Settled(wait) => Some(exited_answer(wait, &life)),
            Until::Text(_) | Until::Prompt | Until::CommandEnded => {
                Some(Answer::plain(false, None))
            }
        });
    }

    /// `conn` went away: its waits go unanswered, their deadlines with them.
    pub(super) fn unwait(&mut self, world: &mut World, conn: ConnId) {
        self.waits.0.retain(|wait| {
            let gone = wait.from.conn == conn;
            if gone {
                world.disarm(&machine::Due::Terminals(Due::Wait(wait.key)));
            }
            !gone
        });
    }

    /// The grants changed: each wait whose connection may not reach it now is refused, its
    /// deadline with it.
    pub(super) fn refuse_waits(&mut self, world: &mut World) {
        for wait in std::mem::take(&mut self.waits.0) {
            if self.reachable(world, wait.from.conn) {
                self.waits.0.push(wait);
                continue;
            }
            world.disarm(&machine::Due::Terminals(Due::Wait(wait.key)));
            // A connection that left took its waits with it (`unwait`).
            if let Some(peer) = world.peers().get(wait.from.conn) {
                let error = refused(peer.grant(), &self.need);
                world.answer(wait.from.conn, wait.from.req, Err(error));
            }
        }
    }

    /// Answers, oldest first, each wait `outcome` gives an answer for, and disarms its
    /// deadline; the others stay.
    fn answer_where(&mut self, world: &mut World, outcome: impl Fn(&Until) -> Option<Answer>) {
        let mut kept = Vec::with_capacity(self.waits.0.len());
        for wait in std::mem::take(&mut self.waits.0) {
            let Some(now) = outcome(&wait.until) else {
                kept.push(wait);
                continue;
            };
            world.disarm(&machine::Due::Terminals(Due::Wait(wait.key)));
            answer(world, wait.from, now);
        }
        self.waits.0 = kept;
    }
}

pub(super) fn answer(world: &mut World, from: Caller, answer: Answer) {
    let (until, took_ms) = match answer.until {
        None => (None, None),
        Some(until) => {
            let (wire, took) = match until {
                settle::Until::Matched => (TerminalWaitUntil::Matched, None),
                settle::Until::Exited => (TerminalWaitUntil::Exited, None),
                settle::Until::Finished(end) => (TerminalWaitUntil::Finished, Some(end.took_ms)),
                settle::Until::Settled => (TerminalWaitUntil::Settled, None),
                settle::Until::Asking => (TerminalWaitUntil::Asking, None),
                settle::Until::Running => (TerminalWaitUntil::Running, None),
                settle::Until::Deadline => (TerminalWaitUntil::Deadline, None),
            };
            (
                Some(Open::Known(wire)),
                took.and_then(|ms| Count::new(ms).ok()),
            )
        }
    };
    let result = TerminalsWaitResult {
        met: answer.met,
        exit: answer.exit,
        until,
        took_ms,
        meta: None,
    };
    world.answer_with(from.conn, from.req, &result);
}
