//! Room for one more terminal (S6): at most `limits.open` run at once, those still opening and
//! those being closed counted; a terminal whose program ended holds no place. What the daemon keeps
//! stays bounded all the same: when a new terminal needs the place of an ended one, the oldest
//! ended one is let go of, and those who hear of it are told it is gone (`exited` with `closed`),
//! as they are of one a client closed. With as many running as may run, the open is refused with
//! [`TERMINALS_FULL`], how many may run and why, so a client says what to do: close one.

use localixd_contracts::acp::Error;
use localixd_contracts::ext::terminals::{TERMINALS_FULL, TerminalExited, TerminalsFull};
use localixd_contracts::wire::{Count, MAX_SAFE, True};

use super::Terminals;
use super::terminal::Life;
use crate::{Level, Log, World};

/// `_ai.localix/terminals/exited`.
const EXITED: &str = "_ai.localix/terminals/exited";

impl Terminals {
    /// Makes room for one more terminal, letting go of the oldest ended ones while every place is
    /// taken; [`TERMINALS_FULL`] when as many run as may run.
    pub(super) fn room(&mut self, world: &mut World) -> Result<(), Error> {
        let most = self.limits.open;
        let running =
            (self.open.iter()).filter(|terminal| !matches!(terminal.life, Life::Ended(_)));
        if running.count().saturating_add(self.opening) >= most {
            return Err(full(most));
        }
        while self.open.len().saturating_add(self.opening) >= most {
            let Some(at) =
                (self.open.iter()).position(|terminal| matches!(terminal.life, Life::Ended(_)))
            else {
                return Err(full(most));
            };
            self.let_go(world, at);
        }
        Ok(())
    }

    /// The ended terminal at `at` is forgotten: each connection that hears of it, while it may
    /// reach it (S1), is told it is gone.
    fn let_go(&mut self, world: &mut World, at: usize) {
        let terminal = self.open.remove(at);
        world.log(Log::new(Level::Info, "terminal.let_go").with("terminal", terminal.id.as_str()));
        let gone = TerminalExited {
            terminal_id: terminal.id.clone(),
            code: None,
            signal: None,
            closed: Some(True),
        };
        let Ok(params) = world.serialized(&gone) else {
            return;
        };
        for conn in terminal.hearers(world) {
            if terminal.reachable(world, conn) {
                world.notify(conn, EXITED, params.clone());
            }
        }
    }
}

/// [`TERMINALS_FULL`] for `most` terminals running.
fn full(most: usize) -> Error {
    let noun = if most == 1 { "terminal" } else { "terminals" };
    let data = TerminalsFull {
        most: Count::new(u64::try_from(most).unwrap_or(MAX_SAFE))
            .unwrap_or(Count::constant::<MAX_SAFE>()),
        reason: format!("at most {most} {noun} may run at once: close one, then open another"),
    };
    let data = serde_json::to_value(data).unwrap_or_default();
    Error::new(
        TERMINALS_FULL,
        "as many terminals run as may run at once".to_owned(),
    )
    .data(data)
}
