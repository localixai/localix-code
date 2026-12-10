//! A terminal's settled waits driven (`settle.rs` weighs one): each is weighed as the terminal
//! changes (its output, its shell's marks, how it takes typing, its end) and at its own due
//! moment, which moves to the soonest the time alone could end it (P1, E5). How the terminal
//! takes typing is also told its viewers when it starts or stops reading a line it does not
//! show (`_ai.localix/terminals/secret`), and kept for `list`.

use localixd_contracts::ext::terminals::TerminalSecret;
use localixd_contracts::time::Now;
use localixd_contracts::wire::SafeInt;
use localixd_vt::Engine;

use super::Due;
use super::settle::{self, Seen, Settle};
use super::terminal::{Life, Terminal};
use super::view::Look;
use super::waits::{Answer, Until, answer};
use crate::World;
use crate::io::Typing;
use crate::machine;

/// `_ai.localix/terminals/secret`.
const SECRET: &str = "_ai.localix/terminals/secret";

impl Terminal {
    /// Whether its program reads a line it does not show now (a password), as last told.
    pub(super) fn secret(&self) -> bool {
        self.pace.typing.is_some_and(Typing::hidden)
    }

    /// The system told how it takes typing now (none: it does not say, or its program ended):
    /// kept, its viewers told when a hidden line starts or stops being read, its settled waits
    /// weighed.
    pub(super) fn typing_now(&mut self, world: &mut World, typing: Option<Typing>) {
        let was = self.secret();
        self.pace.typing = typing;
        let reading = self.secret();
        if reading != was {
            let told = TerminalSecret {
                terminal_id: self.id.clone(),
                reading,
            };
            self.tell(world, SECRET, &told);
        }
        if self.life == Life::Running {
            self.settle(world);
        }
    }

    /// Something a settled wait reads changed, or one's moment came: each is weighed now,
    /// answered when it ends, else its moment moved to the soonest the time alone could end it.
    pub(super) fn settle(&mut self, world: &mut World) {
        let mut kept = Vec::with_capacity(self.waits.0.len());
        for wait in std::mem::take(&mut self.waits.0) {
            let Until::Settled(settled) = &wait.until else {
                kept.push(wait);
                continue;
            };
            match self.weigh(world, settled) {
                Ok(now) => {
                    world.disarm(&machine::Due::Terminals(Due::Wait(wait.key)));
                    answer(world, wait.from, now);
                }
                Err(due) => {
                    world.arm(due, machine::Due::Terminals(Due::Wait(wait.key)));
                    kept.push(wait);
                }
            }
        }
        self.waits.0 = kept;
    }

    /// A settled wait begun at `now`: the text it waits for counted from now, or from the last
    /// typing with `after_input` where that is known; the commands ended counted from the last
    /// typing when a client typed since a wait last took it, else from now. Nothing is taken
    /// here: a wait refused, or answered because the program ended, leaves it for the next.
    pub(super) fn settle_from(
        &mut self,
        now: Now,
        needle: Option<String>,
        after_input: Option<bool>,
        deadline: Now,
    ) -> Settle {
        self.pace.asked = true;
        let before = needle.as_deref().map_or(0, |needle| {
            let shows = self.count(needle);
            match after_input {
                Some(true) => self.pace.count_before_typed(needle, shows).unwrap_or(shows),
                Some(false) | None => shows,
            }
        });
        let ended =
            (self.pace.typed_at).map_or(self.pace.ended, |typed| typed.min(self.pace.ended));
        Settle {
            needle,
            before,
            start: now,
            first: self.pace.version,
            ended,
            deadline,
        }
    }

    /// A settled wait was kept, or answered by what it counted: the commands ended since the
    /// typing are its, and the next wait counts from its start.
    pub(super) fn settle_taken(&mut self) {
        self.pace.typed_at = None;
    }

    /// A client typed `bytes`: kept for the settled waits that follow, the screen read only on
    /// a terminal a settled wait was asked of (on the bottom of its history, as `count` reads).
    pub(super) fn typed_now(&mut self, bytes: &[u8]) {
        if self.pace.asked {
            self.show(Look::default());
        }
        let screen = &self.screen;
        self.pace.typed(bytes, || Engine::search_text(screen));
    }

    /// How the settled wait `wait` ends now, or the moment to weigh it again.
    pub(super) fn weigh(&mut self, world: &World, wait: &Settle) -> Result<Answer, Now> {
        let count = wait
            .needle
            .as_deref()
            .map_or(0, |needle| self.count(needle));
        let exited = self.life != Life::Running;
        let seen = Seen {
            now: world.now(),
            count,
            exited,
            running: self.command.since(),
            pace: &self.pace,
        };
        let until = wait.weigh(seen)?;
        if until == settle::Until::Exited {
            return Ok(exited_answer(wait, &self.life));
        }
        Ok(said(wait, until))
    }

    /// How many times `needle` shows on its screen now, a row that wraps joined to the next.
    fn count(&mut self, needle: &str) -> usize {
        self.show(Look::default());
        settle::count(&Engine::search_text(&self.screen), needle)
    }
}

/// A settled wait's answer for a program that ended (or a terminal being closed): met when it
/// named no text, which the end then cannot show; with the program's exit code when it ended by
/// one.
pub(super) fn exited_answer(wait: &Settle, life: &Life) -> Answer {
    let exit = match life {
        Life::Ended(ended) => ended.code.map(SafeInt::from),
        Life::Running | Life::Closing => None,
    };
    Answer {
        met: wait.needle.is_none(),
        exit,
        until: Some(settle::Until::Exited),
    }
}

/// A settled wait's answer for how it ended: met when its text showed, or, with none named,
/// unless the time ran out.
fn said(wait: &Settle, until: settle::Until) -> Answer {
    let met = match until {
        settle::Until::Matched => true,
        settle::Until::Running | settle::Until::Deadline => false,
        settle::Until::Exited
        | settle::Until::Finished(_)
        | settle::Until::Settled
        | settle::Until::Asking => wait.needle.is_none(),
    };
    let exit = match until {
        settle::Until::Finished(end) => end.code.map(SafeInt::from),
        settle::Until::Matched
        | settle::Until::Exited
        | settle::Until::Settled
        | settle::Until::Asking
        | settle::Until::Running
        | settle::Until::Deadline => None,
    };
    Answer {
        met,
        exit,
        until: Some(until),
    }
}
