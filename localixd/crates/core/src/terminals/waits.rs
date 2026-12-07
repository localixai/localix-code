//! `_ai.localix/terminals/wait`: a caller waits for something in an open terminal, a text on its
//! screen, its shell's next prompt or the end of its next command (by the shell's marks,
//! `said.rs`), or its program's end. Each wait is answered once: `met` when it comes (looked
//! for when it is asked, then after each read of the program's output or as its shell steps),
//! unmet when its own deadline comes (one due moment per wait, disarmed when it is answered
//! sooner, E5) or when the program ends first. A caller that goes away is answered nothing and
//! its waits go. Bounded (S6): at most [`WAITS`] on a terminal at once.

use std::time::Duration;

use localixd_contracts::ext::terminal_events::TerminalStepKind;
use localixd_contracts::ext::terminal_read::{
    TerminalWaitFor, TerminalsWaitParams, TerminalsWaitResult,
};
use localixd_contracts::wire::SafeInt;

use super::terminal::{Life, Terminal};
use super::{Due, Terminals, invalid};
use crate::machine::{self, Caller};
use crate::{ConnId, World};

/// The most waits a terminal holds at once.
pub(super) const WAITS: usize = 64;

/// What a wait waits for.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Until {
    Text(String),
    Prompt,
    CommandEnded,
    Exited,
}

/// One wait not yet answered: its deadline's key, who asked and what for.
#[derive(Debug)]
struct Wait {
    key: u64,
    from: Caller,
    until: Until,
}

/// A terminal's waits not yet answered, oldest first.
#[derive(Debug, Default)]
pub(super) struct Waits(Vec<Wait>);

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
        let until = match params.until {
            TerminalWaitFor::Text { text } => Until::Text(text.as_str().to_owned()),
            TerminalWaitFor::Prompt => Until::Prompt,
            TerminalWaitFor::CommandEnded => Until::CommandEnded,
            TerminalWaitFor::Exited => Until::Exited,
        };
        let now = match (&terminal.life, &until) {
            (Life::Ended(ended), Until::Exited) => Some((true, ended.code.map(SafeInt::from))),
            (Life::Ended(_) | Life::Closing, _) => Some((false, None)),
            (Life::Running, Until::Text(text)) => terminal.shows(text).then_some((true, None)),
            (Life::Running, Until::Prompt | Until::CommandEnded | Until::Exited) => None,
        };
        if let Some((met, exit)) = now {
            return answer(world, from, met, exit);
        }
        if terminal.waits.0.len() >= WAITS {
            let reason = format!("at most {WAITS} waits on a terminal at once");
            let error = invalid(&params.terminal_id, &reason);
            return world.answer(from.conn, from.req, Err(error));
        }
        self.waited = self.waited.saturating_add(1);
        let key = self.waited;
        let deadline = world
            .now()
            .after(Duration::from_millis(params.timeout_ms.get()));
        world.arm(deadline, machine::Due::Terminals(Due::Wait(key)));
        terminal.waits.0.push(Wait { key, from, until });
    }

    /// The wait `key`'s time ran out: it is answered unmet.
    pub(super) fn wait_due(&mut self, world: &mut World, key: u64) {
        for terminal in &mut self.open {
            if let Some(at) = terminal.waits.0.iter().position(|wait| wait.key == key) {
                let wait = terminal.waits.0.remove(at);
                return answer(world, wait.from, false, None);
            }
        }
    }
}

impl Terminal {
    /// Its program wrote: the waits for a text now on its screen are met.
    pub(super) fn met_by_screen(&mut self, world: &mut World) {
        let texts: Vec<String> = (self.waits.0.iter())
            .filter_map(|wait| match &wait.until {
                Until::Text(text) => Some(text.clone()),
                Until::Prompt | Until::CommandEnded | Until::Exited => None,
            })
            .collect();
        let shown: Vec<String> = texts.into_iter().filter(|text| self.shows(text)).collect();
        if !shown.is_empty() {
            let met = |until: &Until| matches!(until, Until::Text(text) if shown.contains(text));
            self.answer_where(world, |until| met(until).then_some((true, None)));
        }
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
        self.answer_where(world, |until| (*until == step).then_some((true, exit)));
    }

    /// Its program ended: a wait for that is met with its exit code, every other is not.
    pub(super) fn waits_end(&mut self, world: &mut World) {
        let Life::Ended(ended) = &self.life else {
            return;
        };
        let exit = ended.code.map(SafeInt::from);
        self.answer_where(world, |until| match until {
            Until::Exited => Some((true, exit)),
            Until::Text(_) | Until::Prompt | Until::CommandEnded => Some((false, None)),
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

    /// Answers, oldest first, each wait `outcome` gives an answer for (met, and the exit it
    /// says), and disarms its deadline; the others stay.
    fn answer_where(
        &mut self,
        world: &mut World,
        outcome: impl Fn(&Until) -> Option<(bool, Option<SafeInt>)>,
    ) {
        let mut kept = Vec::with_capacity(self.waits.0.len());
        for wait in std::mem::take(&mut self.waits.0) {
            let Some((met, exit)) = outcome(&wait.until) else {
                kept.push(wait);
                continue;
            };
            world.disarm(&machine::Due::Terminals(Due::Wait(wait.key)));
            answer(world, wait.from, met, exit);
        }
        self.waits.0 = kept;
    }
}

fn answer(world: &mut World, from: Caller, met: bool, exit: Option<SafeInt>) {
    let result = TerminalsWaitResult {
        met,
        exit,
        meta: None,
    };
    world.answer_with(from.conn, from.req, &result);
}
