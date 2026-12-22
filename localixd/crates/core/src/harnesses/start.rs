//! The pool's calls on the world: a harness started on first use and asked `initialize`, what is
//! asked meanwhile queued in order, its answer making it ready or refused, its stop and its end,
//! a process let go at once (refused, idle) while its end is still to come.

use std::time::Duration;

use localixd_contracts::ProtocolVersion;
use localixd_contracts::acp::{
    ClientAuthCapabilities, ClientCapabilities, ElicitationCapabilities,
    ElicitationFormCapabilities, ElicitationUrlCapabilities, Error, Implementation,
    InitializeRequest, TerminalAuthCapabilities,
};
use localixd_contracts::frame::{AskId, ToHarness};
use localixd_contracts::ids::HarnessId;
use serde_json::Value;

use localixd_contracts::ext::harnesses::HarnessStateKind;

use super::superseded::Started;
use super::{Due, Event, Phase, Queued, Running, Waiting, states};
use crate::HarnessConn;
use crate::effect::{Effect, Spawn};
use crate::machine;
use crate::world::{Dest, World};

/// Deadline in milliseconds for a harness request; `None` when the caller manages its own
/// deadline (`opening.rs` or `learning.rs`).
const fn ask_deadline_ms(method: &str, waiting: &machine::Waiting) -> Option<u64> {
    if let machine::Waiting::Sessions(sessions) = waiting
        && sessions.has_own_deadline()
    {
        return None;
    }
    if matches!(method.as_bytes(), b"auth/login") {
        return Some(super::AUTH_ASK_MS);
    }
    Some(super::ASK_MS)
}

impl World {
    /// Sends a harness a request, starting it first when it is not running; its answer reaches
    /// the family `waiting` names.
    ///
    /// # Errors
    /// `-32602` when no such harness is known, it cannot run here, it was refused for speaking
    /// a version the daemon does not, or the daemon is ending.
    pub fn ask_harness(
        &mut self,
        harness: &HarnessId,
        method: &'static str,
        params: Value,
        waiting: machine::Waiting,
    ) -> Result<AskId, Error> {
        let conn = self.started(harness)?;
        let deadline_ms = ask_deadline_ms(method, &waiting);
        let ask = self.ask(waiting, Dest::Harness(conn));
        if let Some(ms) = deadline_ms {
            let at = self.now.after(Duration::from_millis(ms));
            self.deadlines.arm(at, machine::Due::Pool(Due::Ask(ask)));
        }
        self.send_or_queue(
            harness,
            Queued::Request {
                ask,
                method,
                params,
            },
        );
        Ok(ask)
    }

    /// Takes back the request `ask` sent to the process `conn` (its client cancelled it or left;
    /// the wait is already forgotten): one still queued while the harness starts is dropped and
    /// never sent, one sent is withdrawn (`$/cancel_request` at the edge). A process let go or
    /// stopping is told nothing: its end answers what it had.
    pub(crate) fn withdraw_harness(&mut self, conn: HarnessConn, ask: AskId) {
        // A process waiting for its predecessor's end is not in `by_conn` yet: found by its conn.
        let Some(running) = (self.pool.running.values_mut()).find(|run| run.conn == conn) else {
            return;
        };
        match &mut running.phase {
            Phase::Waiting(queue) | Phase::Starting(queue) => queue.retain(
                |queued| !matches!(queued, Queued::Request { ask: queued, .. } if *queued == ask),
            ),
            Phase::Ready => self.send_harness(conn, ToHarness::Withdraw(ask)),
            Phase::Stopping => {}
        }
    }

    /// Sends a running (or starting) harness a notification; one not running is not started for
    /// it, and nothing is sent.
    pub fn notify_harness(&mut self, harness: &HarnessId, method: &'static str, params: Value) {
        if self.pool.running.contains_key(harness) {
            self.send_or_queue(harness, Queued::Notify { method, params });
        }
    }

    /// The connection of `harness`'s process, started (and asked `initialize`) when none runs.
    /// A process stopped while the daemon runs on (learned, idle) is let go: what it had fails as
    /// at its end, and the next one starts once it has ended, never beside it.
    pub(super) fn started(&mut self, harness: &HarnessId) -> Result<HarnessConn, Error> {
        if let Some(running) = self.pool.running.get(harness) {
            match running.phase {
                Phase::Waiting(_) | Phase::Starting(_) | Phase::Ready => return Ok(running.conn),
                Phase::Stopping if self.pool.shutting_down => {
                    return Err(states::stopping(harness));
                }
                Phase::Stopping => self.let_go(harness, &super::end::gone()),
            }
        }
        if let Some(refused) = self.pool.refusal(harness, self.now) {
            return Err(refused);
        }
        let conn = HarnessConn::new(self.pool.next_conn);
        self.pool.next_conn = self.pool.next_conn.saturating_add(1);
        // A process let go is still ending: this one starts once it has, never beside it.
        let ending = self.pool.by_conn.values().any(|alive| alive == harness);
        let phase = if ending {
            Phase::Waiting(Vec::new())
        } else {
            self.launch(harness, conn);
            Phase::Starting(Vec::new())
        };
        self.pool
            .running
            .insert(harness.clone(), Running { conn, phase });
        Ok(conn)
    }

    /// Starts `harness`'s process as `conn` and asks it `initialize`.
    fn launch(&mut self, harness: &HarnessId, conn: HarnessConn) {
        let Some((launch, started)) = self
            .pool
            .entry(harness)
            .and_then(|entry| Some((entry.launch.clone()?, Started::of(entry))))
        else {
            return;
        };
        self.pool.launched.insert(conn, started);
        self.out.push(Effect::Spawn(Box::new(Spawn {
            conn,
            harness: harness.clone(),
            argv: launch.argv,
            env: launch.env,
        })));
        let ask = self.ask(
            machine::Waiting::Pool(Waiting::Initialize(conn)),
            Dest::Harness(conn),
        );
        // What the daemon, a client of the harness, takes of it: forms and links, put to the
        // session's watchers that take them (`sessions/asks.rs`) or to the client a request was
        // made for (`sessions/tied.rs`); terminal sign-in methods, which a client runs itself
        // (`sign_in.rs`); no file system and no terminal of a client (S3).
        let elicitation = ElicitationCapabilities::new()
            .form(ElicitationFormCapabilities::new())
            .url(ElicitationUrlCapabilities::new());
        let auth = ClientAuthCapabilities::new().terminal(TerminalAuthCapabilities::new());
        let request = InitializeRequest::new(
            ProtocolVersion::V2,
            Implementation::new("localixd", self.version.clone()).title("Localix"),
        )
        .capabilities(
            ClientCapabilities::new()
                .elicitation(elicitation)
                .auth(auth),
        );
        self.send_harness(
            conn,
            ToHarness::Initialize {
                ask,
                request: Box::new(request),
            },
        );
        self.pool.by_conn.insert(conn, harness.clone());
        let at = self.now.after(Duration::from_millis(super::INITIALIZE_MS));
        self.deadlines
            .arm(at, machine::Due::Pool(Due::Initialize(conn)));
    }

    /// A process of `harness` ended: the one waiting for it starts now, if none other still
    /// ends. If the harness can no longer run (e.g. removed or missing after a refresh), the
    /// waiting slot is released and its queued asks fail cleanly (D3, S6).
    pub(super) fn launch_waiting(&mut self, harness: &HarnessId) {
        if self.pool.by_conn.values().any(|alive| alive == harness) {
            return;
        }
        if !self
            .pool
            .running
            .get(harness)
            .is_some_and(|running| matches!(running.phase, Phase::Waiting(_)))
        {
            return;
        }
        if let Some(refused) = self.pool.refusal(harness, self.now) {
            self.emit(machine::Event::Pool(Event::NotStarted(harness.clone())));
            return self.let_go(harness, &refused);
        }
        let Some(running) = self.pool.running.get_mut(harness) else {
            return;
        };
        let Phase::Waiting(queue) = &mut running.phase else {
            return;
        };
        running.phase = Phase::Starting(std::mem::take(queue));
        let conn = running.conn;
        self.launch(harness, conn);
    }

    fn send_or_queue(&mut self, harness: &HarnessId, frame: Queued) {
        let Some(running) = self.pool.running.get_mut(harness) else {
            return;
        };
        match &mut running.phase {
            Phase::Waiting(queue) | Phase::Starting(queue) => queue.push(frame),
            Phase::Ready => {
                let conn = running.conn;
                let frame = self.sent(harness, frame);
                self.send_harness(conn, frame);
            }
            Phase::Stopping => {}
        }
    }

    /// A harness answered `initialize`: v2 makes it ready and sends what waited; anything else
    /// stops it, and what waited is failed by its end. The version it says of itself (`info`) is
    /// its version found when no version call found one (`_ai.localix/harnesses/list`).
    pub(crate) fn initialized(&mut self, conn: HarnessConn, result: Result<Value, Error>) {
        self.deadlines
            .disarm(&machine::Due::Pool(Due::Initialize(conn)));
        let Some(harness) = self.pool.by_conn.get(&conn).cloned() else {
            return;
        };
        let Some(running) = self
            .pool
            .running
            .get_mut(&harness)
            .filter(|running| running.conn == conn)
        else {
            return;
        };
        match result {
            Ok(answer) => {
                let queue = match std::mem::replace(&mut running.phase, Phase::Ready) {
                    Phase::Starting(queue) => queue,
                    Phase::Waiting(_) | Phase::Ready | Phase::Stopping => Vec::new(),
                };
                self.pool
                    .capabilities
                    .insert(harness.clone(), answer["capabilities"].clone());
                let methods = super::sign_in::methods(&answer, self.pool.entry(&harness));
                let signs_in = self.pool.signs_in(&harness, methods);
                let said = serde_json::from_value::<Implementation>(answer["info"].clone());
                let learned = self.pool.said.contains_key(&harness);
                if let (Ok(said), Some(entry)) = (said, self.pool.entry_mut(&harness))
                    && (entry.checked.found.is_none() || learned)
                {
                    let argv = entry.launch.as_ref().map(|launch| launch.argv.clone());
                    entry.checked.found = Some(said.version.clone());
                    (self.pool.said)
                        .insert(harness.clone(), (argv.unwrap_or_default(), said.version));
                }
                for frame in queue {
                    let frame = self.sent(&harness, frame);
                    self.send_harness(conn, frame);
                }
                if signs_in {
                    self.emit(machine::Event::Pool(Event::SignIn(harness.clone())));
                }
                self.emit(machine::Event::Pool(Event::Ready(harness)));
            }
            Err(error) => {
                let code = i32::from(error.code);
                self.log(
                    crate::Log::new(crate::Level::Warn, "harness.initialize_failed")
                        .with("harness", harness.as_str())
                        .with("code", code),
                );
                let now = self.now;
                self.pool.ended_at(&harness, now);
                self.emit(machine::Event::Pool(Event::NotStarted(harness.clone())));
                let refusal = if code == localixd_contracts::frame::LOWER_VERSION {
                    self.unsupported(&harness)
                } else {
                    self.pool.entry(&harness).map(states::did_not_start)
                };
                self.let_go(
                    &harness,
                    &refusal.unwrap_or_else(|| states::unknown(&harness)),
                );
            }
        }
    }

    /// The harness answered in an ACP version the daemon does not speak (the shell's wire says
    /// it with `LOWER_VERSION`): its state is `unsupported` from now on (D3),
    /// and the refusal every use of it gets.
    fn unsupported(&mut self, harness: &HarnessId) -> Option<Error> {
        let entry = self.pool.entry_mut(harness)?;
        entry.summary.state = HarnessStateKind::Unsupported.into();
        let argv = entry.launch.as_ref().map(|launch| launch.argv.clone());
        let refusal = states::of_state(entry);
        self.pool
            .unsupported
            .insert(harness.clone(), argv.unwrap_or_default());
        self.emit(machine::Event::Pool(Event::Unsupported(harness.clone())));
        refusal
    }
}

impl World {
    /// A frame as it goes to `harness`, whose `initialize` answer is known by now: a request's
    /// `mcpServers` keep the MCP bridge's `http` servers only when it advertised `http` ones
    /// (`sessions::for_harness`), said in the log when any is cut.
    fn sent(&mut self, harness: &HarnessId, frame: Queued) -> ToHarness {
        match frame {
            Queued::Request {
                ask,
                method,
                mut params,
            } => {
                let caps = self.pool.capabilities.get(harness);
                let cut = match (self.mcp_bridge.as_deref(), params.get_mut("mcpServers")) {
                    (Some(base), Some(servers)) => {
                        crate::sessions::for_harness(base, caps, servers)
                    }
                    (None, _) | (_, None) => 0,
                };
                if cut > 0 {
                    let said = crate::Log::new(crate::Level::Debug, "mcp.not_given");
                    self.log(said.with("harness", harness.as_str()).with("servers", cut));
                }
                ToHarness::Request {
                    ask,
                    method,
                    params,
                }
            }
            Queued::Notify { method, params } => ToHarness::Notify { method, params },
        }
    }
}
