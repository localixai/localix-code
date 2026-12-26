//! `session/new`: the harness `_meta` `ai.localix/harness` names (else the default) is asked
//! `session/new` with the client's folder and MCP servers (D4: not its `_meta`), the harness's
//! session gets the daemon's id from the store (D5), its stream is born whole and the client
//! watches it. The answer is the session's state (the daemon's picker first) and is held until the
//! list has the session (`index::Event::Listed`), so a client hears `sessions/changed` before it.

use localixd_contracts::acp::{Error, NewSessionRequest};
use localixd_contracts::ids::{HarnessId, SessionId};
use localixd_contracts::meta::{HARNESS, HarnessPick, MetaKey, SessionKind};
use localixd_contracts::store::HarnessFacts;
use localixd_contracts::wire::Meta;
use serde_json::{Map, Value, json};

use super::feed::JoinFrom;
use super::live::Live;
use super::narrowed::place;
use super::wait::{MadeWait, StoredWait};
use super::{Event, Sessions, Wait, Waiting, narrowed, picker, system};
use crate::effect::StoreCall;
use crate::machine::{self, Caller};
use crate::numbered::epoch_of;
use crate::{ConnId, Level, Log, World};

/// Why a session is raised `Created`: where it came from is decided once, by its making.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Making {
    /// A client made it through the daemon (`session/new`): made here, whoever listed it first.
    New,
    /// A client made it for itself, no chat of the person's (`system.rs`): this connection's.
    System(ConnId),
    /// A client made it for itself and goes on with it later (`system.rs`).
    Aside,
    /// The same session raised again (moved to another harness, made anew there): where it came
    /// from stays as it was.
    Again,
}

impl Sessions {
    /// What a client gets back about a session's state: its options as the picker presents
    /// them (a mode's unguarded values marked, `rules.rs`), the commands its harness offered, and its harness.
    pub(super) fn state_of(&self, world: &World, id: &SessionId) -> Value {
        let Some(live) = self.live.get(id) else {
            return json!({});
        };
        let options = self.presented(world, (&live.harness, &live.options), live.switchable);
        let mut state = Map::new();
        state.insert("configOptions".to_owned(), Value::Array(options));
        if let Some(commands) = &live.commands {
            state.insert("availableCommands".to_owned(), commands.clone());
        }
        let mut meta = picker::harness_meta(world.pool(), &live.harness);
        if live.owner.is_some() {
            meta[MetaKey::Kind.as_str()] = json!(SessionKind::System);
        } else if world.asides.contains(id) {
            meta[MetaKey::Kind.as_str()] = json!(SessionKind::Aside);
        }
        state.insert("_meta".to_owned(), meta);
        Value::Object(state)
    }

    /// The session's state as `conn`'s device is shown it: its picker narrowed to the harnesses
    /// that device may start a session on (`picker::shown_to`).
    pub(super) fn state_for(&self, world: &World, id: &SessionId, conn: ConnId) -> Value {
        let mut state = self.state_of(world, id);
        if let Some(live) = self.live.get(id) {
            picker::shown_to(world, conn, &live.cwd, &mut state["configOptions"]);
        }
        state
    }

    /// Learns a harness's options, for pickers of sessions elsewhere, and tells the store.
    pub(super) fn learn(
        &mut self,
        world: &mut World,
        harness: &HarnessId,
        options: Option<&Value>,
    ) {
        let Some(options) = options.and_then(Value::as_array) else {
            return;
        };
        self.learned.insert(harness.clone(), options.clone());
        let built = self.learned_at(world, harness);
        self.spare_offers(world, harness);
        let Ok(options) = serde_json::from_value(Value::Array(options.clone())) else {
            return;
        };
        let change = HarnessFacts {
            options: Some(options),
            options_at: built.version,
            options_build: built.build,
            options_said_ms: Some(world.wall_millis()),
            ..HarnessFacts::default()
        };
        Self::save_facts(world, harness, change);
    }

    /// Tells the store what was learned of a harness.
    pub(super) fn save_facts(world: &mut World, harness: &HarnessId, change: HarnessFacts) {
        let call = StoreCall::SaveFacts {
            harness: harness.clone(),
            change: Box::new(change),
        };
        world.store(call, machine::Waiting::Sessions(Waiting(Wait::Written)));
    }

    pub(super) fn new_session(
        &mut self,
        world: &mut World,
        from: Caller,
        cwd: &str,
        request: &NewSessionRequest,
    ) {
        let harness = match harness_for(world, request.meta.as_ref()) {
            Ok(harness) => harness,
            Err(error) => return world.answer(from.conn, from.req, Err(error)),
        };
        let kind = match system::kind_for(world, from.conn, request.meta.as_ref()) {
            Ok(kind) => kind,
            Err(error) => return world.answer(from.conn, from.req, Err(error)),
        };
        let mcp = world
            .serialized(&request.mcp_servers)
            .unwrap_or_else(|_| json!([]));
        let initial = request
            .config_options
            .iter()
            .filter_map(|entry| serde_json::to_value(entry).ok())
            .collect();
        // A spare made ahead in this folder with these servers is the session at once; the next
        // is asked for, made with the servers this chat gives. An application's own leaves it alone.
        let chat = kind == SessionKind::Chat;
        let spare = chat.then(|| self.take_spare(&harness, cwd, &mcp)).flatten();
        if chat {
            self.chat_servers(&harness, &mcp);
        }
        if let Some(spare) = spare {
            let said = Log::new(Level::Info, "session.spare_taken");
            world.log(said.with("harness", harness.as_str()));
            Self::apply_initial(
                world,
                (from, harness.clone(), cwd.to_owned(), mcp, kind),
                spare,
                initial,
            );
            return self.keep_spare(world, &harness, cwd);
        }
        // A client's own (`acp`) servers reach the harness through the bridge (`bridge.rs`).
        let at = place(world, cwd, &harness);
        let servers = self.bridge.new_servers(world, from, at, &mcp);
        let made = json!({ "cwd": cwd, "mcpServers": servers });
        let waiting = Wait::Made(Box::new(MadeWait {
            from,
            harness: harness.clone(),
            cwd: cwd.to_owned(),
            mcp,
            initial,
            kind,
        }));
        let waiting = machine::Waiting::Sessions(Waiting(waiting));
        if let Err(error) = world.ask_harness(&harness, "session/new", made, waiting) {
            return world.answer(from.conn, from.req, Err(error));
        }
        if chat {
            self.keep_spare(world, &harness, cwd);
        }
    }

    /// The harness made the session: the store is asked its id.
    pub(super) fn made(
        world: &mut World,
        (from, harness, cwd, mcp, kind): super::initial::Making,
        answer: Value,
    ) {
        let (harness_session, answer) = match super::moves::made_in(answer) {
            Ok(made) => made,
            Err(error) => return world.answer(from.conn, from.req, Err(error)),
        };
        let call = StoreCall::IdFor {
            harness: harness.clone(),
            harness_session: harness_session.clone(),
            cwd: cwd.clone(),
        };
        let waiting = Wait::Stored(Box::new(StoredWait {
            from,
            harness,
            harness_session,
            cwd,
            answer,
            mcp,
            kind,
        }));
        world.store(call, machine::Waiting::Sessions(Waiting(waiting)));
    }

    /// The session has the daemon's id: it is live, its stream born whole, the client watches
    /// it, the list is told, and the answer waits for the list. One whose client left meanwhile,
    /// or may start none there any more, is let go; an application's own dialog is deleted then, as
    /// its question is.
    pub(super) fn stored(&mut self, world: &mut World, stored: StoredWait, id: &SessionId) {
        let StoredWait {
            from,
            harness,
            harness_session,
            cwd,
            answer,
            mcp,
            kind,
        } = stored;
        // The device's grant may have changed since the gate let the call through.
        let refused = narrowed::start_refused(world, from.conn, (&cwd, &harness), mcp.clone())
            .or_else(|| system::no_room(world, kind));
        // A dialog no client knows is nobody's to delete: it ends as a system session does.
        let kind = match kind {
            SessionKind::Aside if refused.is_some() => SessionKind::System,
            SessionKind::Chat | SessionKind::System | SessionKind::Aside => kind,
        };
        self.bridge.made(from, id);
        let mut live = Live::new(harness.clone(), harness_session.clone(), cwd.clone());
        live.switchable = true;
        live.open = world.pool().ready(&harness);
        live.made_mcp = Some(mcp);
        live.options = answer["configOptions"]
            .as_array()
            .cloned()
            .unwrap_or_default();
        live.commands = answer.get("availableCommands").cloned();
        live.spoke_at = Some(world.now());
        let making = match kind {
            SessionKind::Chat => Making::New,
            SessionKind::System => {
                system::made(world, from.conn, &mut live, id);
                Making::System(from.conn)
            }
            SessionKind::Aside => {
                system::aside(world, (from.conn, &harness), id);
                Making::Aside
            }
        };
        self.learn(world, &harness, answer.get("configOptions"));
        self.learn_commands(world, (&harness, &cwd), answer.get("availableCommands"));
        self.live.add(id.clone(), live);
        if kind != SessionKind::System {
            self.held.used(id, &harness);
        }
        self.streams
            .born(id, epoch_of(world.random(), world.random()));
        let live = &self.live;
        self.streams
            .trim_empty(live.len(), |other| live.get(other).is_some());
        let for_nobody = refused.is_some();
        if let Some(error) = refused {
            world.answer(from.conn, from.req, Err(error));
        } else {
            self.join(world, id, from.conn, &JoinFrom::after(0, false));
            let mut state = Map::new();
            state.insert("sessionId".to_owned(), id.as_str().into());
            if let Value::Object(rest) = self.state_for(world, id, from.conn) {
                state.extend(rest);
            }
            self.announcing
                .insert(id.clone(), (from, Value::Object(state)));
        }
        world.emit(machine::Event::Sessions(Event::Created {
            session: id.clone(),
            harness,
            harness_session,
            cwd,
            making,
        }));
        if for_nobody {
            self.left(world, id, None);
        }
    }
}

/// The harness a new session is for: the one `meta` names (`ai.localix/harness`), else the default.
pub(super) fn harness_for(world: &World, meta: Option<&Meta>) -> Result<HarnessId, Error> {
    meta.and_then(|meta| meta.get(HARNESS).cloned())
        .and_then(|pick| serde_json::from_value::<HarnessPick>(pick).ok())
        .map(|pick| pick.id)
        .or_else(|| world.pool().default_harness().cloned())
        .ok_or_else(|| Error::invalid_params().data("no harness can run on this machine"))
}
