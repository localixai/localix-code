//! Spare sessions: a new chat starts at once. When a client shows a new chat (`session/options`
//! for a new session in a folder, `options_of.rs`), the harness it would start in is asked a
//! `session/new` there ahead of time, and the session it makes is kept aside: never indexed,
//! listed or shown, its own updates dropped as any unknown session's (`live.rs`). It is made with
//! the MCP servers the last chat of that harness was made with, or before one the last chat of any
//! harness (none before the first): a client gives the same ones to each chat it starts, in any
//! harness (its window's or its editor's tools), so from its second chat on the spare fits, also
//! in a harness it moves to. The client's `session/new` for that harness in that folder with
//! those servers takes it instead of waiting on the harness (`made.rs`), and the next spare is
//! asked for at once. One spare per harness: a chat drafted in another folder, or made with other
//! servers, lets the old one go (closed in its harness).
//!
//! A spare holds its process (the idle stop waits for none, `idle.rs`): the harness stays started
//! for the chat to come. Its answer also teaches what a session of the harness offers (its models,
//! modes and commands), as learning does (`learning.rs`). One whose models are no longer those the
//! harness offers is let go (`spare_offers`). It ends with its process, and does not keep a
//! process its harness was upgraded past (`harnesses/superseded.rs`). Spares are kept
//! only where options are learned ahead (`Boot::learn_in`): never in the tests that do not ask.

use std::collections::BTreeMap;

use localixd_contracts::acp::Error;
use localixd_contracts::ids::HarnessId;
use serde_json::{Value, json};

use super::wait::SparedWait;
use super::{Sessions, Wait, Waiting, picker};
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
    /// The MCP servers it was asked with, as the daemon sends them to the harness.
    mcp: Value,
    state: State,
}

/// The spare of each harness, and the MCP servers its last chat was made with.
#[derive(Debug, Default)]
pub(super) struct Spares {
    kept: BTreeMap<HarnessId, Spare>,
    servers: BTreeMap<HarnessId, Value>,
    /// The servers the last chat of any harness was made with.
    last: Option<Value>,
}

impl Spares {
    /// Whether `harness` has a spare, made or being made: its process is kept for it.
    pub(super) fn holds(&self, harness: &HarnessId) -> bool {
        self.kept.contains_key(harness)
    }

    /// The servers a spare of `harness` is made with: its last chat's, else any harness's last
    /// chat's, none before one.
    fn servers(&self, harness: &HarnessId) -> Value {
        self.servers
            .get(harness)
            .or(self.last.as_ref())
            .cloned()
            .unwrap_or_else(|| json!([]))
    }
}

impl Sessions {
    /// A chat of `harness` was made with `mcp`: its spares are made with those servers from now.
    pub(super) fn chat_servers(&mut self, harness: &HarnessId, mcp: &Value) {
        self.spares.servers.insert(harness.clone(), mcp.clone());
        self.spares.last = Some(mcp.clone());
    }

    /// A new chat is drafted with `harness` in `cwd`: a spare is kept there, asked for when there
    /// is none in that folder with the servers chats are made with (another let go).
    pub(super) fn keep_spare(&mut self, world: &mut World, harness: &HarnessId, cwd: &str) {
        if !self.learns_ahead() || self.is_home(cwd) {
            return;
        }
        let mcp = self.spares.servers(harness);
        // A spare is made before any client says it serves a server, so none would answer its
        // harness's first MCP calls (`bridge.rs`): chats with a client's own servers take none.
        if super::bridge::has_acp(&mcp) {
            return self.let_spare_go(world, harness);
        }
        if let Some(spare) = self.spares.kept.get(harness) {
            if spare.cwd == cwd && spare.mcp == mcp {
                return;
            }
            // One being made finds itself unwanted when it is answered, and is closed then.
            if let State::Made(made) = &spare.state {
                close(world, harness, &made["sessionId"]);
            }
        }
        let spare = Spare {
            cwd: cwd.to_owned(),
            mcp: mcp.clone(),
            state: State::Making,
        };
        self.spares.kept.insert(harness.clone(), spare);
        let waiting = Wait::Spared(Box::new(SparedWait {
            harness: harness.clone(),
            cwd: cwd.to_owned(),
            mcp: mcp.clone(),
        }));
        let waiting = machine::Waiting::Sessions(Waiting(waiting));
        let params = json!({ "cwd": cwd, "mcpServers": mcp });
        if world
            .ask_harness(harness, "session/new", params, waiting)
            .is_err()
        {
            self.spares.kept.remove(harness);
        }
    }

    /// The harness answered a spare's `session/new`: kept when it is still the one wanted, else
    /// closed; either way what it offers is learned.
    pub(super) fn spared(
        &mut self,
        world: &mut World,
        (harness, cwd, mcp): (&HarnessId, String, Value),
        answer: Result<Value, Error>,
    ) {
        let wanted = self.spares.kept.get(harness).is_some_and(|spare| {
            spare.cwd == cwd && spare.mcp == mcp && matches!(spare.state, State::Making)
        });
        let made = match answer {
            Ok(made) => made,
            Err(error) => {
                if wanted {
                    self.spares.kept.remove(harness);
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
            if let Some(spare) = self.spares.kept.get_mut(harness) {
                spare.state = State::Made(made);
            }
        } else {
            if wanted {
                self.spares.kept.remove(harness);
            }
            close(world, harness, &made["sessionId"]);
        }
    }

    /// The spare a client's `session/new` of `harness` in `cwd` with `mcp` takes: one made there
    /// with the same MCP servers. The next is asked for by the caller once the session is on its
    /// way.
    pub(super) fn take_spare(
        &mut self,
        harness: &HarnessId,
        cwd: &str,
        mcp: &Value,
    ) -> Option<Value> {
        let ready = self.spares.kept.get(harness).is_some_and(|spare| {
            spare.cwd == cwd && spare.mcp == *mcp && matches!(spare.state, State::Made(_))
        });
        if !ready {
            return None;
        }
        match self.spares.kept.remove(harness)?.state {
            State::Made(made) => Some(made),
            State::Making => None,
        }
    }

    /// `harness` was just learned: a spare made while it offered other models is let go, so a new
    /// chat never starts with a list older than the picker it was chosen from.
    pub(super) fn spare_offers(&mut self, world: &mut World, harness: &HarnessId) {
        let Some(State::Made(made)) = self.spares.kept.get(harness).map(|spare| &spare.state)
        else {
            return;
        };
        let known = self.learned.get(harness).map_or(&[][..], Vec::as_slice);
        let its = made["configOptions"]
            .as_array()
            .map_or(&[][..], Vec::as_slice);
        if picker::models_of(known) != picker::models_of(its) {
            self.let_spare_go(world, harness);
        }
    }

    /// `harness` keeps no spare from now: one made is closed in it.
    fn let_spare_go(&mut self, world: &mut World, harness: &HarnessId) {
        if let Some(Spare {
            state: State::Made(made),
            ..
        }) = self.spares.kept.remove(harness)
        {
            close(world, harness, &made["sessionId"]);
        }
    }

    /// `harness`'s process ended or never started: its spare with it.
    pub(super) fn spare_gone(&mut self, harness: &HarnessId) {
        self.spares.kept.remove(harness);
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
    let waiting = machine::Waiting::Sessions(Waiting(Wait::Closed {
        from: None,
        id: None,
    }));
    let params = json!({ "sessionId": session });
    let _not_running = world.ask_harness(harness, "session/close", params, waiting);
}
