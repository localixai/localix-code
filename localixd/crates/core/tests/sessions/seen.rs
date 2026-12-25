//! The rig's fake store, a session made through it, and how a test reads what a client was
//! sent.

use localixd_contracts::access::DeviceGrant;
use localixd_contracts::frame::{Inbound, ReqId, ToClient};
use localixd_contracts::ids::{HarnessId, SessionId};
use localixd_contracts::store::{QueueWrite, SessionRecord, SpentKey};
use localixd_core::{ClientEvent, ConnId, Input, StoreAnswer, StoreCall};
use serde_json::{Value, json};

use crate::rig::{Asked, CWD, Got, NO_ANSWER, Rig};

impl Rig {
    /// What a client was sent, as a test reads it; an error's `data` and message kept by its
    /// request.
    pub(crate) fn got_of(&mut self, frame: ToClient) -> Got {
        match frame {
            ToClient::Answer { req, result } => {
                if let Err(error) = &result {
                    let data = error.data.clone().unwrap_or(Value::Null);
                    self.refusals.insert(req, data);
                    self.said.insert(req, error.message.clone());
                }
                let result = result.map(|json| json.value());
                Got::Answer(req, result.map_err(|error| i32::from(error.code)))
            }
            ToClient::Notify { method, params } => Got::Note(method, params.value()),
            ToClient::Ask {
                ask,
                method,
                params,
            } => Got::Ask(ask, method, params),
            ToClient::Withdraw(ask) => Got::Withdraw(ask),
        }
    }

    /// A session made through the harness: its id and the harness's own id of it.
    pub(crate) fn new_session(&mut self, conn: ConnId, theirs: &str) -> String {
        let req = self.request(conn, "session/new", json!({ "cwd": CWD, "mcpServers": [] }));
        let asked = self.take("session/new");
        self.answer(&asked, json!({ "sessionId": theirs, "configOptions": [] }));
        let got = self.drain(conn);
        Self::answer_to(&got, req).unwrap()["sessionId"]
            .as_str()
            .unwrap()
            .to_owned()
    }

    /// The id of a harness session, made on first sight as the store makes it.
    fn id_for(&mut self, harness: HarnessId, harness_session: String, cwd: String) -> SessionId {
        if let Some(record) = self
            .records
            .values()
            .find(|record| record.harness_session == harness_session)
        {
            return record.id.clone();
        }
        self.store_ids += 1;
        let id = SessionId::new(format!("s-{}", self.store_ids));
        let record = SessionRecord {
            id: id.clone(),
            harness,
            harness_session,
            cwd,
            title: None,
            kept: false,
            origin: localixd_contracts::meta::SessionOrigin::Made,
            listed: localixd_contracts::store::Listed::default(),
        };
        self.records.insert(id.as_str().to_owned(), record);
        id
    }

    pub(crate) fn store(&mut self, call: StoreCall) -> StoreAnswer {
        match call {
            StoreCall::IdFor {
                harness,
                harness_session,
                cwd,
            } => StoreAnswer::Id(self.id_for(harness, harness_session, cwd)),
            StoreCall::Get(id) => StoreAnswer::Record(self.records.get(id.as_str()).cloned()),
            StoreCall::Remove(id) => {
                self.records.remove(id.as_str());
                self.queues.rows.retain(|row| row.session != id);
                self.queues.spent.retain(|key| key.session != id);
                StoreAnswer::Done
            }
            StoreCall::Rebind {
                id,
                harness,
                harness_session,
            } => {
                if let Some(record) = self.records.get_mut(id.as_str()) {
                    record.harness = harness;
                    record.harness_session = harness_session;
                    record.kept = false;
                }
                StoreAnswer::Done
            }
            StoreCall::SaveFacts { harness, change } => {
                let facts = self.facts.entry(harness).or_default();
                if change.options.is_some() {
                    facts.options = change.options;
                }
                if change.options_at.is_some() {
                    facts.options_at = change.options_at;
                }
                if change.options_build.is_some() {
                    facts.options_build = change.options_build;
                }
                if change.options_said_ms.is_some() {
                    facts.options_said_ms = change.options_said_ms;
                }
                if change.unlearned.is_some() {
                    facts.unlearned = change.unlearned;
                }
                if change.commands.is_some() {
                    facts.commands = change.commands;
                }
                StoreAnswer::Done
            }
            StoreCall::SaveQueue(write) => self.save_queue(*write),
            StoreCall::SetFavorites(_)
            | StoreCall::SetPref { .. }
            | StoreCall::SetProjects(_)
            | StoreCall::SaveWork(_)
            | StoreCall::Mark { .. } => StoreAnswer::Done,
            StoreCall::Keep(id) => {
                if let Some(record) = self.records.get_mut(id.as_str()) {
                    record.kept = true;
                }
                StoreAnswer::Done
            }
            StoreCall::Rename { id, title } => {
                if let Some(record) = self.records.get_mut(id.as_str()) {
                    record.title = Some(title);
                }
                StoreAnswer::Done
            }
        }
    }

    /// Keeps one change of a queue as `localixd-store` does.
    fn save_queue(&mut self, write: QueueWrite) -> StoreAnswer {
        let QueueWrite {
            session,
            gone,
            put,
            moved,
            kept_until,
            ..
        } = write;
        if put.is_some() && !self.records.contains_key(session.as_str()) {
            return StoreAnswer::Failed("no such session".to_owned());
        }
        let rows = &mut self.queues.rows;
        for (key, sent) in gone {
            rows.retain(|row| row.session != session || row.key != key);
            self.queues.spent.push(SpentKey {
                session: session.clone(),
                key,
                sent,
                kept_until,
            });
        }
        rows.extend(put);
        for (key, place, going) in moved {
            for row in rows.iter_mut() {
                if row.session == session && row.key == key {
                    (row.place, row.going) = (place, going);
                }
            }
        }
        StoreAnswer::Done
    }

    /// The daemon started again on the same folder: a new core over the same store (its records,
    /// the queues and the facts saved), no client connected and no harness running. The devices let
    /// in are the owner's.
    pub(crate) fn restarted(self) -> Self {
        let later = self.wall_ms + self.now + 1_000;
        let mut again = Self::booted_at(self.harnesses, self.facts, later);
        let owner = [DeviceGrant::owner()];
        again.core = again.core.with_queues(self.queues.clone(), &owner);
        again.queues = self.queues;
        again.records = self.records;
        again.store_ids = self.store_ids;
        again.harness_caps = self.harness_caps;
        again.harness_meta = self.harness_meta;
        again
    }

    /// The harness refuses a request with `code` and `message`.
    pub(crate) fn refuse(&mut self, asked: &Asked, code: i32, message: &str) {
        let error = localixd_contracts::acp::Error::new(code, message.to_owned());
        self.feed(Input::from_harness(
            asked.conn,
            Inbound::Answer {
                ask: asked.ask,
                result: Err(error),
            },
        ));
    }

    /// The harness sends a `session/update` of its session `theirs`.
    pub(crate) fn update(&mut self, theirs: &str, update: &Value) {
        let conn = self.harness.unwrap();
        let params = json!({ "sessionId": theirs, "update": update });
        self.feed(Input::from_harness(
            conn,
            Inbound::Notification {
                method: "session/update".into(),
                params,
            },
        ));
    }

    /// The machine answers every print it held, in order, and holds no more.
    pub(crate) fn release_prints(&mut self) {
        for (ask, call) in self.prints_held.take().unwrap_or_default() {
            if let Some(answer) = self.read(call) {
                self.feed(Input::Read(ask, answer));
            }
        }
    }

    /// Every answer among what a client was sent.
    pub(crate) fn answers(got: &[Got]) -> Vec<&Result<Value, i32>> {
        (got.iter())
            .filter_map(|got| match got {
                Got::Answer(_, result) => Some(result),
                Got::Note(..) | Got::Ask(..) | Got::Withdraw(_) => None,
            })
            .collect()
    }

    /// The store answers every call it held, in order, and holds no more.
    pub(crate) fn release_store(&mut self) {
        for (ask, call) in self.store_held.take().unwrap_or_default() {
            let answer = self.store(call);
            self.feed(Input::Store(ask, answer));
        }
    }

    /// Takes what a client was sent so far.
    pub(crate) fn drain(&mut self, conn: ConnId) -> Vec<Got> {
        self.got.remove(&conn).unwrap_or_default()
    }

    /// The answer to `req` among what a client was sent.
    pub(crate) fn answer_to(got: &[Got], req: ReqId) -> Result<Value, i32> {
        let found = got.iter().find_map(|got| {
            if let Got::Answer(of, result) = got
                && *of == req
            {
                return Some(result.clone());
            }
            None
        });
        // No answer reads as an error no daemon sends, which no test expects.
        found.unwrap_or(Err(NO_ANSWER))
    }

    /// The session updates a client was sent, in order.
    pub(crate) fn updates(got: &[Got]) -> Vec<Value> {
        got.iter()
            .filter_map(|got| {
                if let Got::Note("session/update", note) = got {
                    return Some(note.clone());
                }
                None
            })
            .collect()
    }

    /// A client connects as the owner and says `initialize`, taking these questions beyond
    /// permissions (`capabilities.elicitation`).
    pub(crate) fn client_taking(&mut self, elicitation: &Value) -> ConnId {
        self.conns += 1;
        let conn = ConnId::new(self.conns);
        self.feed(Input::Client(
            conn,
            ClientEvent::Opened(Box::new(DeviceGrant::owner())),
        ));
        let capabilities = json!({ "elicitation": elicitation, "_meta": localixd_contracts::meta::advertisement() });
        let info = json!({ "protocolVersion": 2, "capabilities": capabilities, "info": { "name": "t", "version": "0" } });
        self.request(conn, "initialize", info);
        self.got.remove(&conn);
        conn
    }

    /// The harness says `method` (a notification other than an update).
    pub(crate) fn harness_notify(&mut self, method: &str, params: Value) {
        let conn = self.harness.unwrap();
        self.feed(Input::from_harness(
            conn,
            Inbound::Notification {
                method: method.to_owned(),
                params,
            },
        ));
    }

    /// The harness asks a request of the daemon.
    pub(crate) fn harness_request(&mut self, req: u64, method: &str, params: Value) {
        let conn = self.harness.unwrap();
        self.feed(Input::from_harness(
            conn,
            Inbound::Request {
                req: ReqId::new(req),
                method: method.into(),
                params,
            },
        ));
    }

    /// The clock moves on, and what came due is due.
    pub(crate) fn tick(&mut self, millis: u64) {
        self.now += millis;
        if self
            .core
            .next_due()
            .is_some_and(|due| due.as_millis() <= self.now)
        {
            self.feed(Input::Due);
        }
    }
}
