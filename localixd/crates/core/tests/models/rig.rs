//! The test's core and store: a core with no harness, a store that keeps what it is told or
//! refuses, and what each client was sent, kept until the test takes it.

use std::collections::BTreeMap;

use localixd_contracts::access::DeviceGrant;
use localixd_contracts::acp::Error;
use localixd_contracts::ext::models::ModelValue;
use localixd_contracts::frame::{Inbound, ReqId, ToClient};
use localixd_contracts::time::Now;
use localixd_core::{Boot, ClientEvent, ConnId, Core, Effect, Input, StoreAnswer, StoreCall};
use serde_json::{Value, json};

pub(crate) const LIST: &str = "_ai.localix/models/favorites";
pub(crate) const STAR: &str = "_ai.localix/models/favorite";
pub(crate) const CHANGED: &str = "_ai.localix/models/favorites_changed";

pub(crate) fn values(names: &[&str]) -> Vec<ModelValue> {
    names
        .iter()
        .map(|name| ModelValue::try_from((*name).to_owned()).unwrap())
        .collect()
}

/// What a client was sent.
#[derive(Debug, PartialEq)]
pub(crate) enum Got {
    Answer(ReqId, Result<Value, Error>),
    Note(&'static str, Value),
}

/// A core and a store that keeps what it is told (or refuses), with what each client was sent.
pub(crate) struct Rig {
    core: Core,
    next_conn: u64,
    next_req: u64,
    got: BTreeMap<ConnId, Vec<Got>>,
    /// What the store holds, in order.
    pub(crate) kept: Vec<ModelValue>,
    /// How many writes the store was asked for.
    pub(crate) writes: usize,
    pub(crate) refuse: bool,
}

impl Rig {
    pub(crate) fn new() -> Self {
        Self::starting_with(Vec::new())
    }

    /// A daemon that starts with `kept`, as the store has it at boot.
    pub(crate) fn starting_with(kept: Vec<ModelValue>) -> Self {
        let boot = Boot {
            version: "0.1.0".to_owned(),
            harnesses: Vec::new(),
            default_harness: None,
            harness_idle_ms: localixd_core::harnesses::IDLE_MS,
            seed: 3,
            wall_ms: 1_764_288_000_000,
            access: localixd_core::access::Settings::default(),
            facts: BTreeMap::new(),
            learn_in: None,
            limits: BTreeMap::new(),
            rules: BTreeMap::new(),
            listed: Vec::new(),
            leftover: Vec::new(),
            asides: Vec::new(),
        };
        Self {
            core: Core::new(boot).with_favorites(kept.clone()),
            next_conn: 0,
            next_req: 0,
            got: BTreeMap::new(),
            kept,
            writes: 0,
            refuse: false,
        }
    }

    /// The daemon started again over what the store kept.
    pub(crate) fn restarted(self) -> Self {
        Self::starting_with(self.kept)
    }

    pub(crate) fn feed(&mut self, input: Input) {
        let effects: Vec<Effect> = self.core.on(Now::from_millis(1), input).collect();
        let mut back = Vec::new();
        for effect in effects {
            match effect {
                Effect::Client(conn, ToClient::Answer { req, result }) => {
                    self.got
                        .entry(conn)
                        .or_default()
                        .push(Got::Answer(req, result.map(|json| json.value())));
                }
                Effect::Client(conn, ToClient::Notify { method, params }) => {
                    self.got
                        .entry(conn)
                        .or_default()
                        .push(Got::Note(method, params.value()));
                }
                Effect::Store(ask, StoreCall::SetFavorites(list)) => {
                    self.writes += 1;
                    let answer = if self.refuse {
                        StoreAnswer::Failed("disk full".to_owned())
                    } else {
                        self.kept = list;
                        StoreAnswer::Done
                    };
                    back.push(Input::Store(ask, answer));
                }
                Effect::Client(..)
                | Effect::CloseClient(_)
                | Effect::Spawn(_)
                | Effect::Harness(..)
                | Effect::Stop(_)
                | Effect::Store(..)
                | Effect::Read(..)
                | Effect::Git(..)
                | Effect::Watch(_)
                | Effect::Listing(_)
                | Effect::Log(_)
                | Effect::Exit
                | Effect::Devices(..)
                | Effect::Screens(..)
                | Effect::Account(..)
                | Effect::Terminal(_)
                | Effect::Computer(_)
                | Effect::Mcp(..)
                | Effect::FollowLog(_) => {}
            }
        }
        for input in back {
            self.feed(input);
        }
    }

    /// A client of `grant` that said `initialize`, advertising the extension or not.
    pub(crate) fn client_of(&mut self, grant: DeviceGrant, extension: bool) -> ConnId {
        self.next_conn += 1;
        let conn = ConnId::new(self.next_conn);
        self.feed(Input::Client(conn, ClientEvent::Opened(Box::new(grant))));
        let capabilities = if extension {
            json!({ "_meta": localixd_contracts::meta::advertisement() })
        } else {
            json!({})
        };
        self.request(
            conn,
            "initialize",
            json!({ "protocolVersion": 2, "capabilities": capabilities,
                    "info": { "name": "t", "version": "0" } }),
        );
        self.got.remove(&conn);
        conn
    }

    pub(crate) fn client(&mut self) -> ConnId {
        self.client_of(DeviceGrant::owner(), true)
    }

    pub(crate) fn request(&mut self, conn: ConnId, method: &str, params: Value) -> ReqId {
        self.next_req += 1;
        let req = ReqId::new(self.next_req);
        let frame = Inbound::Request {
            req,
            method: method.to_owned(),
            params,
        };
        self.feed(Input::from_client(conn, frame));
        req
    }

    /// Takes what `conn` was sent.
    pub(crate) fn drain(&mut self, conn: ConnId) -> Vec<Got> {
        self.got.remove(&conn).unwrap_or_default()
    }

    /// The favourites `conn` reads.
    pub(crate) fn read(&mut self, conn: ConnId) -> Vec<String> {
        let req = self.request(conn, LIST, json!({}));
        let result = answer_to(&self.drain(conn), req).unwrap().unwrap();
        listed(&result)
    }

    /// Stars or unstars `value` as `conn`, giving the answer.
    pub(crate) fn star(&mut self, conn: ConnId, value: &str, on: bool) -> Result<Value, Error> {
        let req = self.request(conn, STAR, json!({ "value": value, "on": on }));
        answer_to(&self.drain(conn), req).unwrap()
    }
}

/// The answer to `req` among what a client was sent.
pub(crate) fn answer_to(got: &[Got], req: ReqId) -> Option<Result<Value, Error>> {
    got.iter().find_map(|got| match got {
        Got::Answer(of, result) if *of == req => Some(result.clone()),
        Got::Answer(..) | Got::Note(..) => None,
    })
}

pub(crate) fn listed(result: &Value) -> Vec<String> {
    result["favorites"]
        .as_array()
        .unwrap()
        .iter()
        .map(|value| value.as_str().unwrap().to_owned())
        .collect()
}

/// The lists `favorites_changed` told, in order.
pub(crate) fn told(got: &[Got]) -> Vec<Vec<String>> {
    got.iter()
        .filter_map(|got| match got {
            Got::Note(CHANGED, params) => Some(listed(params)),
            Got::Note(..) | Got::Answer(..) => None,
        })
        .collect()
}

pub(crate) fn code(error: &Error) -> i32 {
    i32::from(error.code)
}
