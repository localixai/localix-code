//! One chat with its queue, for the queue's tests: what is asked of it by its key, what its
//! clients were told of it last, and the agent that takes its prompts.

use localixd_contracts::access::DeviceGrant;
use localixd_contracts::frame::ReqId;
use localixd_core::{ClientEvent, ConnId, Ended, HarnessEvent, Input};
use serde_json::{Value, json};

use crate::rig::{Asked, CWD, Got, NO_ANSWER, Rig};

/// The end of a turn.
pub(crate) fn idle(stop: &str) -> Value {
    json!({ "sessionUpdate": "state_update", "state": "idle", "stopReason": stop })
}

/// A chat `h-1` made by the client `me`, which watches it.
pub(crate) struct Chat {
    pub(crate) rig: Rig,
    pub(crate) me: ConnId,
    pub(crate) id: String,
    /// How many messages its agent took.
    taken: usize,
}

impl Chat {
    /// With no turn.
    pub(crate) fn new() -> Self {
        let mut rig = Rig::new();
        let me = rig.client();
        let id = rig.new_session(me, "h-1");
        Self {
            rig,
            me,
            id,
            taken: 0,
        }
    }

    /// With a turn that runs, of a prompt that is not the queue's.
    pub(crate) fn running() -> Self {
        let mut chat = Self::new();
        chat.turn();
        chat
    }

    /// A client that asks with ACP alone sends a prompt.
    pub(crate) fn plain(&mut self) {
        let prompt = json!({ "sessionId": self.id, "prompt": [{ "type": "text", "text": "go" }] });
        self.rig.request(self.me, "session/prompt", prompt);
    }

    /// The same, and its turn runs.
    pub(crate) fn turn(&mut self) {
        self.plain();
        let asked = self.rig.take("session/prompt");
        self.took(&asked);
    }

    /// The agent took `asked`, and its turn runs.
    pub(crate) fn took(&mut self, asked: &Asked) {
        self.taken += 1;
        let message = format!("m-{}", self.taken);
        self.rig.answer(asked, json!({ "messageId": message }));
        let running = json!({ "sessionUpdate": "state_update", "state": "running" });
        self.rig.update("h-1", &running);
    }

    /// The agent takes the one prompt it was given; its key.
    pub(crate) fn takes(&mut self) -> String {
        let asked = self.rig.take("session/prompt");
        assert!(!self.rig.was_asked("session/prompt"), "one at a time");
        self.took(&asked);
        asked.params["idempotencyKey"].as_str().unwrap().to_owned()
    }

    /// The daemon started again, with `me` connected anew.
    pub(crate) fn started_again(self) -> Self {
        let mut rig = self.rig.restarted();
        let me = rig.client();
        Self { rig, me, ..self }
    }

    /// The daemon started again: `me` connects anew and opens the chat, which its agent kept.
    pub(crate) fn restarted(self) -> Self {
        let mut chat = self.started_again();
        for record in chat.rig.records.values_mut() {
            record.kept = true;
        }
        chat.open(chat.me);
        chat
    }

    /// `conn` opens the chat, which its agent opens for it when it has to.
    pub(crate) fn open(&mut self, conn: ConnId) -> Value {
        let params = json!({ "sessionId": self.id, "cwd": CWD, "mcpServers": [] });
        let req = self.rig.request(conn, "session/resume", params);
        if self.rig.was_asked("session/resume") {
            let asked = self.rig.take("session/resume");
            self.rig.answer(&asked, json!({ "configOptions": [] }));
        }
        let got = self.rig.got.get(&conn).cloned().unwrap_or_default();
        Rig::answer_to(&got, req).unwrap()
    }

    /// Another client of the owner's that watches the chat.
    pub(crate) fn watcher(&mut self) -> ConnId {
        let conn = self.rig.client();
        self.open(conn);
        conn
    }

    /// A client that speaks ACP alone and watches the chat.
    pub(crate) fn plain_watcher(&mut self) -> ConnId {
        self.rig.conns += 1;
        let conn = ConnId::new(self.rig.conns);
        let grant = Box::new(DeviceGrant::owner());
        self.rig
            .feed(Input::Client(conn, ClientEvent::Opened(grant)));
        let info = json!({ "protocolVersion": 2, "capabilities": {}, "info": { "name": "t", "version": "0" } });
        self.rig.request(conn, "initialize", info);
        self.open(conn);
        conn
    }

    pub(crate) fn put(&mut self, key: &str) -> ReqId {
        self.put_instead(key, &[])
    }

    pub(crate) fn put_instead(&mut self, key: &str, instead: &[&str]) -> ReqId {
        self.put_blocks(key, &json!([{ "type": "text", "text": key }]), instead)
    }

    pub(crate) fn put_blocks(&mut self, key: &str, blocks: &Value, instead: &[&str]) -> ReqId {
        self.put_as(self.me, (key, blocks), instead)
    }

    pub(crate) fn put_as(
        &mut self,
        conn: ConnId,
        (key, blocks): (&str, &Value),
        instead: &[&str],
    ) -> ReqId {
        let mut params = json!({ "sessionId": self.id, "key": key, "prompt": blocks });
        if !instead.is_empty() {
            params["instead"] = json!(instead);
        }
        self.rig.request(conn, "_ai.localix/queue/put", params)
    }

    /// A message written while the queue stands, or while the turn a person stopped still ends.
    pub(crate) fn write(&mut self, key: &str) -> ReqId {
        let prompt = json!([{ "type": "text", "text": key }]);
        let params = json!({ "sessionId": self.id, "key": key, "prompt": prompt, "resume": true });
        self.rig.request(self.me, "_ai.localix/queue/put", params)
    }

    /// `now` of the prompt `key`, or `resume`, as a client makes the call again whose answer was
    /// lost: it names the queue's `stands` of the first time.
    pub(crate) fn again(&mut self, key: Option<&str>, stands: &Value) -> ReqId {
        let what = if key.is_some() { "now" } else { "resume" };
        let mut params = json!({ "sessionId": self.id, "stands": stands });
        if let Some(key) = key {
            params["key"] = json!(key);
        }
        self.rig
            .request(self.me, &format!("_ai.localix/queue/{what}"), params)
    }

    /// `get`, `remove` or `now` of one prompt.
    pub(crate) fn ask(&mut self, what: &str, key: &str) -> ReqId {
        self.ask_as(self.me, what, key)
    }

    pub(crate) fn ask_as(&mut self, conn: ConnId, what: &str, key: &str) -> ReqId {
        let method = format!("_ai.localix/queue/{what}");
        let params = json!({ "sessionId": self.id, "key": key });
        self.rig.request(conn, &method, params)
    }

    pub(crate) fn resume(&mut self) -> ReqId {
        let params = json!({ "sessionId": self.id });
        self.rig
            .request(self.me, "_ai.localix/queue/resume", params)
    }

    /// The agent's process ends by itself.
    pub(crate) fn agent_ends(&mut self) {
        let conn = self.rig.harness.unwrap();
        let ended = HarnessEvent::Ended(Ended {
            code: Some(1),
            signal: None,
            stopped: false,
        });
        self.rig.feed(Input::Harness(conn, ended));
    }

    /// The person stops the chat.
    pub(crate) fn stop(&mut self) {
        let frame = localixd_contracts::frame::Inbound::Notification {
            method: "session/cancel".into(),
            params: json!({ "sessionId": self.id }),
        };
        self.rig.feed(Input::from_client(self.me, frame));
    }

    /// What was answered `req`, whoever asked: its result, or its error's code; none yet.
    pub(crate) fn answer(&self, req: ReqId) -> Option<Value> {
        let answers = (self.rig.got.values()).map(|got| Rig::answer_to(got, req));
        let mut answers = answers.filter(|answer| *answer != Err(NO_ANSWER));
        answers
            .next()
            .map(|answer| answer.unwrap_or_else(|code| json!(code)))
    }

    /// The queue as `conn` was last told it.
    pub(crate) fn told_whole(&self, conn: ConnId) -> Option<Value> {
        let got = self.rig.got.get(&conn)?;
        got.iter().rev().find_map(|got| match got {
            Got::Note("_ai.localix/queue/changed", params) => Some(params["queue"].clone()),
            Got::Note(..) | Got::Answer(..) | Got::Ask(..) | Got::Withdraw(_) => None,
        })
    }

    /// The keys of the queue as `conn` was last told it.
    pub(crate) fn told(&self, conn: ConnId) -> Option<Vec<String>> {
        self.told_whole(conn).map(|queue| keys(&queue))
    }

    /// The queue as a client that opens the chat now is given it.
    pub(crate) fn queue(&mut self) -> Value {
        let conn = self.rig.client();
        let answer = self.open(conn);
        self.rig.close(conn);
        let none = json!({ "prompts": [] });
        let queue = answer["_meta"].get("ai.localix/queue").cloned();
        queue.unwrap_or(none)
    }

    pub(crate) fn keys(&mut self) -> Vec<String> {
        keys(&self.queue())
    }
}

/// The keys of a queue's prompts, in order.
pub(crate) fn keys(queue: &Value) -> Vec<String> {
    let prompts = queue["prompts"].as_array().unwrap();
    let key = |prompt: &Value| prompt["key"].as_str().unwrap().to_owned();
    prompts.iter().map(key).collect()
}
