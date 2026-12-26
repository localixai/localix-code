//! A core driven as a client would drive the daemon (an in-process core and test clients),
//! sans IO: clients are connection numbers, the harness is whatever the test answers
//! (every request it is sent waits in `asked` until the test says), the store is a map. Every
//! effect lands where a test can look at it.

#[path = "rig_harness.rs"]
mod harness;
#[path = "reads.rs"]
mod reads;

use harness::entry;

use std::collections::BTreeMap;

use localixd_contracts::access::DeviceGrant;
use localixd_contracts::frame::{AskId, Inbound, ReqId, ToHarness};
use localixd_contracts::ids::HarnessId;
use localixd_contracts::store::{HarnessFacts, SessionRecord};
use localixd_contracts::time::Now;
use localixd_core::{
    Boot, ClientEvent, ConnId, Core, Effect, HarnessConn, HarnessEntry, Input, Print, ReadCall,
};
use serde_json::{Value, json};

/// A request the harness was sent and not answered yet.
#[derive(Debug, Clone)]
pub(crate) struct Asked {
    /// The harness process it was sent to.
    pub(crate) conn: HarnessConn,
    pub(crate) ask: AskId,
    pub(crate) method: &'static str,
    pub(crate) params: Value,
}

/// What [`Rig::answer_to`] says of a request never answered.
pub(crate) const NO_ANSWER: i32 = i32::MIN;

/// What one client was sent, in order.
#[derive(Debug, Clone, PartialEq)]
pub(crate) enum Got {
    Answer(ReqId, Result<Value, i32>),
    Note(&'static str, Value),
    Ask(AskId, &'static str, Value),
    Withdraw(AskId),
}

pub(crate) struct Rig {
    pub(crate) core: Core,
    pub(crate) now: u64,
    pub(crate) harness: Option<HarnessConn>,
    /// Which harness each process started is.
    pub(crate) spawned: BTreeMap<HarnessConn, String>,
    pub(crate) asked: Vec<Asked>,
    pub(crate) notified: Vec<(&'static str, Value)>,
    pub(crate) got: BTreeMap<ConnId, Vec<Got>>,
    pub(crate) records: BTreeMap<String, SessionRecord>,
    /// The sessions' queues as the store keeps them.
    pub(crate) queues: localixd_contracts::store::QueueKept,
    /// The machine's session files by path, as a print read finds them; the paths read, in order.
    pub(crate) prints: BTreeMap<String, Print>,
    pub(crate) printed: Vec<String>,
    /// The roots a session's file was looked for under.
    pub(crate) found: Vec<String>,
    /// When it was started, on the wall clock.
    pub(crate) wall_ms: u64,
    next_req: u64,
    pub(crate) conns: u64,
    pub(crate) store_ids: u64,
    /// The harnesses it was booted with, and each one's facts as saved: what a daemon started
    /// again on the same folder boots with (`Rig::restarted`).
    pub(crate) harnesses: Vec<HarnessEntry>,
    pub(crate) facts: BTreeMap<HarnessId, HarnessFacts>,
    /// The `data` of each error a client was answered, by its request.
    pub(crate) refusals: BTreeMap<ReqId, Value>,
    /// The message of each error a client was answered, by its request.
    pub(crate) said: BTreeMap<ReqId, String>,
    /// While set, the prints of files asked of the machine wait here (`Rig::release_prints`).
    pub(crate) prints_held: Option<Vec<(AskId, ReadCall)>>,
    /// While set, the store's calls wait here unanswered (`Rig::release_store`).
    pub(crate) store_held: Option<Vec<(AskId, localixd_core::StoreCall)>>,
    /// Whether the core said `Effect::Exit`.
    pub(crate) exited: bool,
    /// How many harness stops the core asked for.
    pub(crate) stops: usize,
    /// The `capabilities` the harness answers `initialize` with (none when null).
    pub(crate) harness_caps: Value,
    /// The `_meta` of that answer (none when null).
    pub(crate) harness_meta: Value,
    /// While set, the harness does not answer `initialize`.
    pub(crate) silent: bool,
    /// What the core answered the harness's own requests, by their number.
    pub(crate) harness_answers: BTreeMap<ReqId, Result<Value, i32>>,
    /// What the core answered the messages posted to its MCP bridge, in order.
    pub(crate) mcp: Vec<(localixd_core::McpCallId, localixd_core::McpReply)>,
    /// What the core asked the machine's component (LXD-043).
    pub(crate) computer: Vec<localixd_core::computer::ComputerCall>,
    /// Every log line the core wrote.
    pub(crate) logs: Vec<localixd_core::Log>,
}

pub(crate) const CWD: &str = "/work";

impl Rig {
    pub(crate) fn new() -> Self {
        Self::following(None)
    }

    /// A rig whose harness keeps its sessions in `sessions_dir`: their files are followed.
    pub(crate) fn following(sessions_dir: Option<&str>) -> Self {
        Self::of(vec![entry("fake", sessions_dir)])
    }

    /// A rig with these harnesses, each able to run here; the first is the default.
    pub(crate) fn with_harnesses(ids: &[&str]) -> Self {
        Self::of(ids.iter().map(|id| entry(id, None)).collect())
    }

    fn of(harnesses: Vec<HarnessEntry>) -> Self {
        Self::booted(harnesses, BTreeMap::new())
    }

    /// A core booted with `harnesses` and the facts earlier runs saved.
    pub(crate) fn booted(
        harnesses: Vec<HarnessEntry>,
        facts: BTreeMap<HarnessId, HarnessFacts>,
    ) -> Self {
        Self::booted_at(harnesses, facts, 1_700_000_000_000)
    }

    /// The same, started at `wall_ms` on the wall clock.
    pub(crate) fn booted_at(
        harnesses: Vec<HarnessEntry>,
        facts: BTreeMap<HarnessId, HarnessFacts>,
        wall_ms: u64,
    ) -> Self {
        let default_harness = harnesses.first().map(|entry| entry.summary.id.clone());
        let boot = Boot {
            version: "0.1.0".into(),
            harnesses: harnesses.clone(),
            default_harness,
            harness_idle_ms: localixd_core::harnesses::IDLE_MS,
            seed: 7,
            wall_ms,
            access: localixd_core::access::Settings::default(),
            facts: facts.clone(),
            learn_in: None,
            limits: BTreeMap::new(),
            rules: BTreeMap::new(),
            listed: Vec::new(),
            leftover: Vec::new(),
            asides: Vec::new(),
        };
        Self {
            core: Core::new(boot),
            wall_ms,
            now: 0,
            harness: None,
            spawned: BTreeMap::new(),
            asked: Vec::new(),
            notified: Vec::new(),
            got: BTreeMap::new(),
            records: BTreeMap::new(),
            queues: localixd_contracts::store::QueueKept::default(),
            prints: BTreeMap::new(),
            printed: Vec::new(),
            found: Vec::new(),
            next_req: 0,
            conns: 0,
            store_ids: 0,
            harnesses,
            facts,
            refusals: BTreeMap::new(),
            said: BTreeMap::new(),
            prints_held: None,
            store_held: None,
            exited: false,
            stops: 0,
            harness_caps: Value::Null,
            harness_meta: Value::Null,
            silent: false,
            harness_answers: BTreeMap::new(),
            mcp: Vec::new(),
            computer: Vec::new(),
            logs: Vec::new(),
        }
    }

    /// The same, with the daemon's OS user set, so a component of it is let in (LXD-043).
    pub(crate) fn computing(self, user: &str) -> Self {
        Self {
            core: self.core.with_computer_user(user.to_owned()),
            ..self
        }
    }

    /// The same, with the person's work as the store kept it (`Core::with_work`).
    pub(crate) fn working(self, kept: localixd_contracts::store::WorkKept) -> Self {
        Self {
            core: self.core.with_work(kept),
            ..self
        }
    }

    /// The same, with an MCP bridge at `base` (`Core::with_mcp_bridge`), before any client, and
    /// a harness that advertises `http` MCP servers, as one must to be sent the bridge's.
    pub(crate) fn bridged(mut self, base: &str) -> Self {
        self.harness_caps["session"]["mcp"]["http"] = json!({});
        Self {
            core: self.core.with_mcp_bridge(Some(base.to_owned())),
            ..self
        }
    }

    /// Feeds one input and carries out every effect, the store's answers fed back at once.
    pub(crate) fn feed(&mut self, input: Input) {
        let effects: Vec<Effect> = self.core.on(Now::from_millis(self.now), input).collect();
        let mut stored = Vec::new();
        for effect in effects {
            match effect {
                Effect::Client(conn, frame) => {
                    let got = self.got_of(frame);
                    self.got.entry(conn).or_default().push(got);
                }
                Effect::Spawn(spawn) => {
                    self.harness = Some(spawn.conn);
                    self.spawned
                        .insert(spawn.conn, spawn.harness.as_str().to_owned());
                }
                Effect::Harness(_, ToHarness::Initialize { .. }) if self.silent => {}
                Effect::Harness(conn, ToHarness::Initialize { ask, .. }) => {
                    let result = Ok(self.initialized());
                    stored.push(Input::from_harness(conn, Inbound::Answer { ask, result }));
                }
                Effect::Harness(
                    conn,
                    ToHarness::Request {
                        ask,
                        method,
                        params,
                    },
                ) => {
                    self.asked.push(Asked {
                        conn,
                        ask,
                        method,
                        params,
                    });
                }
                Effect::Harness(_, ToHarness::Notify { method, params }) => {
                    self.notified.push((method, params));
                }
                // A withdrawal is noted as the edge says it: `$/cancel_request` under the ask.
                Effect::Harness(_, ToHarness::Withdraw(ask)) => {
                    let params = json!({ "requestId": ask.get() });
                    self.notified.push(("$/cancel_request", params));
                }
                Effect::Store(ask, call) => match &mut self.store_held {
                    Some(held) => held.push((ask, call)),
                    None => stored.push(Input::Store(ask, self.store(call))),
                },
                Effect::Exit => self.exited = true,
                Effect::Harness(_, ToHarness::Answer { req, result }) => {
                    let result = result.map_err(|error| i32::from(error.code));
                    self.harness_answers.insert(req, result);
                }
                Effect::Stop(_) => self.stops += 1,
                Effect::Read(ask, call) => {
                    if let (Some(held), ReadCall::Print(_)) = (&mut self.prints_held, &call) {
                        held.push((ask, call));
                    } else if let Some(answer) = self.read(call) {
                        stored.push(Input::Read(ask, answer));
                    }
                }
                Effect::Mcp(call, reply) => self.mcp.push((call, reply)),
                Effect::Computer(call) => self.computer.push(call),
                Effect::Log(line) => self.logs.push(line),
                // The sessions' rig reads no other files, git or machine: nothing answers.
                Effect::CloseClient(_)
                | Effect::Terminal(_)
                | Effect::Devices(..)
                | Effect::Screens(..)
                | Effect::Account(..)
                | Effect::Watch(_)
                | Effect::Listing(_)
                | Effect::Git(..)
                | Effect::FollowLog(_) => {}
            }
        }
        for input in stored {
            self.feed(input);
        }
    }

    /// A client connects and says `initialize`.
    pub(crate) fn client(&mut self) -> ConnId {
        self.client_with(DeviceGrant::owner())
    }

    /// A client connects on a device with `grant` and says `initialize`.
    pub(crate) fn client_with(&mut self, grant: DeviceGrant) -> ConnId {
        self.client_called(grant, &json!({ "name": "t", "version": "0" }))
    }

    /// The same, saying `who` it is (`initialize`'s `info`).
    pub(crate) fn client_called(&mut self, grant: DeviceGrant, who: &Value) -> ConnId {
        self.conns += 1;
        let conn = ConnId::new(self.conns);
        self.feed(Input::Client(conn, ClientEvent::Opened(Box::new(grant))));
        let info = json!({ "protocolVersion": 2, "capabilities": { "_meta": localixd_contracts::meta::advertisement() }, "info": who });
        self.request(conn, "initialize", info);
        self.got.remove(&conn);
        conn
    }

    pub(crate) fn close(&mut self, conn: ConnId) {
        self.feed(Input::from_client(conn, Inbound::Closed));
    }

    pub(crate) fn request(&mut self, conn: ConnId, method: &str, params: Value) -> ReqId {
        self.next_req += 1;
        let req = ReqId::new(self.next_req);
        self.feed(Input::from_client(
            conn,
            Inbound::Request {
                req,
                method: method.to_owned(),
                params,
            },
        ));
        req
    }

    /// A client answers a question the core put to it.
    pub(crate) fn answer_ask(&mut self, conn: ConnId, ask: AskId, result: Value) {
        self.feed(Input::from_client(
            conn,
            Inbound::Answer {
                ask,
                result: Ok(result),
            },
        ));
    }

    /// The oldest request of `method` the harness was sent, taken.
    pub(crate) fn take(&mut self, method: &str) -> Asked {
        let at = self
            .asked
            .iter()
            .position(|asked| asked.method == method)
            .unwrap_or_else(|| {
                panic!(
                    "the harness was not asked {method}: {:?}",
                    self.asked.iter().map(|a| a.method).collect::<Vec<_>>()
                )
            });
        self.asked.remove(at)
    }

    pub(crate) fn was_asked(&self, method: &str) -> bool {
        self.asked.iter().any(|asked| asked.method == method)
    }

    /// The harness answers a request.
    pub(crate) fn answer(&mut self, asked: &Asked, result: Value) {
        self.feed(Input::from_harness(
            asked.conn,
            Inbound::Answer {
                ask: asked.ask,
                result: Ok(result),
            },
        ));
    }
}
