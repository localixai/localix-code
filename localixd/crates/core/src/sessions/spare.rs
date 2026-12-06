//! Spare sessions: a new chat starts at once. When a client shows a new chat (`session/options`
//! for a new session in a folder, `options_of.rs`), the harness it would start in is asked a
//! `session/new` there ahead of time, with no MCP servers, and the session it makes is kept aside:
//! never indexed, listed or shown, its own updates dropped as any unknown session's (`live.rs`).
//! The client's `session/new` for that harness in that folder with no MCP servers takes it instead
//! of waiting on the harness (`made.rs`), and the next spare is asked for at once. One spare per
//! harness: a chat drafted in another folder lets the old one go (closed in its harness).
//!
//! A spare holds its process (the idle stop waits for none, `idle.rs`): the harness stays started
//! for the chat to come. Its answer also teaches what a session of the harness offers (its models,
//! modes and commands), as learning does (`learning.rs`). It ends with its process. Spares are kept
//! only where options are learned ahead (`Boot::learn_in`): never in the tests that do not ask.

use std::collections::BTreeMap;

use localixd_contracts::acp::Error;
use localixd_contracts::ids::HarnessId;
use serde_json::{Value, json};

use super::{Sessions, Wait, Waiting};
use crate::{Level, Log, World, machine};

/// A spare being made, or made: the harness's whole `session/new` answer.
#[derive(Debug, Clone)]
enum State {
    Making,
    Made(Value),
}

#[derive(Debug, Clone)]
struct Spare {
    cwd: String,
    state: State,
}

/// The spare of each harness.
#[derive(Debug, Default)]
pub(super) struct Spares(BTreeMap<HarnessId, Spare>);

impl Spares {
    /// Whether `harness` has a spare, made or being made: its process is kept for it.
    pub(super) fn holds(&self, harness: &HarnessId) -> bool {
        self.0.contains_key(harness)
    }
}

impl Sessions {
    /// A new chat is drafted with `harness` in `cwd`: a spare is kept there, asked for when there
    /// is none in that folder (one elsewhere let go).
    pub(super) fn keep_spare(&mut self, world: &mut World, harness: &HarnessId, cwd: &str) {
        if !self.learns_ahead() || self.is_home(cwd) {
            return;
        }
        if let Some(spare) = self.spares.0.get(harness) {
            if spare.cwd == cwd {
                return;
            }
            // One being made finds itself unwanted when it is answered, and is closed then.
            if let State::Made(made) = &spare.state {
                close(world, harness, &made["sessionId"]);
            }
        }
        let spare = Spare {
            cwd: cwd.to_owned(),
            state: State::Making,
        };
        self.spares.0.insert(harness.clone(), spare);
        let waiting = Wait::Spared {
            harness: harness.clone(),
            cwd: cwd.to_owned(),
        };
        let waiting = machine::Waiting::Sessions(Waiting(waiting));
        let params = json!({ "cwd": cwd, "mcpServers": [] });
        if world
            .ask_harness(harness, "session/new", params, waiting)
            .is_err()
        {
            self.spares.0.remove(harness);
        }
    }

    /// The harness answered a spare's `session/new`: kept when it is still the one wanted, else
    /// closed; either way what it offers is learned.
    pub(super) fn spared(
        &mut self,
        world: &mut World,
        (harness, cwd): (&HarnessId, String),
        answer: Result<Value, Error>,
    ) {
        let wanted = self
            .spares
            .0
            .get(harness)
            .is_some_and(|spare| spare.cwd == cwd && matches!(spare.state, State::Making));
        let made = match answer {
            Ok(made) => made,
            Err(error) => {
                if wanted {
                    self.spares.0.remove(harness);
                }
                let said = Log::new(Level::Info, "harness.spare_refused")
                    .with("harness", harness.as_str())
                    .with("code", i32::from(error.code));
                return world.log(said);
            }
        };
        self.learn(world, harness, made.get("configOptions"));
        self.learn_commands(world, (harness, &cwd), made.get("availableCommands"));
        if wanted && made["sessionId"].is_string() {
            if let Some(spare) = self.spares.0.get_mut(harness) {
                spare.state = State::Made(made);
            }
        } else {
            if wanted {
                self.spares.0.remove(harness);
            }
            close(world, harness, &made["sessionId"]);
        }
    }

    /// The spare a client's `session/new` of `harness` in `cwd` with `mcp` takes: one made there,
    /// when the client gives no MCP servers (the spare was made with none). The next is asked for
    /// by the caller once the session is on its way.
    pub(super) fn take_spare(
        &mut self,
        harness: &HarnessId,
        cwd: &str,
        mcp: &Value,
    ) -> Option<Value> {
        let none = mcp.as_array().is_some_and(Vec::is_empty);
        let ready = self
            .spares
            .0
            .get(harness)
            .is_some_and(|spare| spare.cwd == cwd && matches!(spare.state, State::Made(_)));
        if !none || !ready {
            return None;
        }
        match self.spares.0.remove(harness)?.state {
            State::Made(made) => Some(made),
            State::Making => None,
        }
    }

    /// `harness`'s process ended or never started: its spare with it.
    pub(super) fn spare_gone(&mut self, harness: &HarnessId) {
        self.spares.0.remove(harness);
    }
}

/// Closes a session no one takes (a spare let go, a trial answered), when its harness runs and can
/// close one; a harness that cannot keeps it until its process ends.
pub(super) fn close(world: &mut World, harness: &HarnessId, session: &Value) {
    if !session.is_string()
        || world.pool().running(harness).is_none()
        || !world.pool().advertised(harness, &["session", "close"])
    {
        return;
    }
    let waiting = machine::Waiting::Sessions(Waiting(Wait::Closed { from: None }));
    let params = json!({ "sessionId": session });
    let _not_running = world.ask_harness(harness, "session/close", params, waiting);
}
