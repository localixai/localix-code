//! The machine's devices with a screen through the whole core (`_ai.localix/screens/*`): what a
//! shell needs they need, a start is one however many ask, everyone who may hears it begin and
//! end, and only a client on this machine is given an address of its loopback. The keeper, which
//! runs the devices' program, is the test's: its answers come when the test gives them.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    clippy::indexing_slicing,
    reason = "test code: a broken expectation is the test's failure"
)]

use std::collections::BTreeMap;

use localixd_contracts::access::{ACCESS_REFUSED, Capability, Decision, Decisions, DeviceGrant};
use localixd_contracts::ext::screens::{ScreenId, ScreenOs};
use localixd_contracts::frame::{AskId, Inbound, ReqId, ToClient};
use localixd_contracts::ids::DeviceId;
use localixd_contracts::time::Now;
use localixd_core::{Boot, ClientEvent, ConnId, Core, Effect, Input, ScreensAnswer, ScreensAsk};
use serde_json::{Value, json};

const CHANGED: &str = "_ai.localix/screens/changed";

struct Rig {
    core: Core,
    /// What the keeper was asked and has not answered.
    asked: Vec<(AskId, ScreensAsk)>,
    reqs: u64,
    answers: BTreeMap<ReqId, Result<Value, (i32, Value)>>,
    told: Vec<(ConnId, Value)>,
}

impl Rig {
    fn new() -> Self {
        let boot = Boot {
            version: "9.9.9".to_owned(),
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
            core: Core::new(boot),
            asked: Vec::new(),
            reqs: 0,
            answers: BTreeMap::new(),
            told: Vec::new(),
        }
    }

    fn feed(&mut self, input: Input) {
        for effect in self.core.on(Now::from_millis(9), input) {
            if let Effect::Screens(ask, call) = effect {
                self.asked.push((ask, call));
            } else if let Effect::Client(conn, frame) = effect {
                match frame {
                    ToClient::Answer { req, result } => {
                        let result = result.map(|json| json.value()).map_err(|error| {
                            let data = serde_json::to_value(&error).unwrap()["data"].clone();
                            (i32::from(error.code), data)
                        });
                        self.answers.insert(req, result);
                    }
                    ToClient::Notify { method, params } if method == CHANGED => {
                        self.told.push((conn, params.value()));
                    }
                    ToClient::Notify { .. } | ToClient::Ask { .. } | ToClient::Withdraw(_) => {}
                }
            }
        }
    }

    /// A client of a device that is `device`, whose right to a shell is `shell`.
    fn client(&mut self, conn: u64, device: DeviceId, shell: Decision) -> ConnId {
        let conn = ConnId::new(conn);
        let grant = DeviceGrant {
            device,
            decisions: Decisions::all(Decision::Allow).with(Capability::TerminalsShell, shell),
            ..DeviceGrant::owner()
        };
        self.feed(Input::Client(conn, ClientEvent::Opened(Box::new(grant))));
        let caps = json!({ "_meta": localixd_contracts::meta::advertisement() });
        let hello = json!({ "protocolVersion": 2, "capabilities": caps,
                            "info": { "name": "t", "version": "0" } });
        let said = self.call(conn, "initialize", hello);
        self.answers.remove(&said).unwrap().unwrap();
        conn
    }

    fn here(&mut self) -> ConnId {
        self.client(1, DeviceId::local(), Decision::Allow)
    }

    fn call(&mut self, conn: ConnId, method: &str, params: Value) -> ReqId {
        self.reqs += 1;
        let req = ReqId::new(self.reqs);
        let frame = Inbound::Request {
            req,
            method: method.to_owned(),
            params,
        };
        self.feed(Input::from_client(conn, frame));
        req
    }

    fn screens(&mut self, conn: ConnId, what: &str, id: &str) -> ReqId {
        let method = format!("_ai.localix/screens/{what}");
        self.call(conn, &method, json!({ "id": id }))
    }

    /// The keeper answers what it was asked first.
    fn keeper(&mut self, answer: ScreensAnswer) -> ScreensAsk {
        let (ask, call) = self.asked.remove(0);
        self.feed(Input::Screens(ask, answer));
        call
    }

    /// The core learns the devices, by a list.
    fn listed(&mut self, conn: ConnId) {
        self.call(conn, "_ai.localix/screens/list", json!({}));
        self.keeper(devices("stopped"));
    }
}

/// The keeper's word on one device, a phone in `state`.
fn devices(state: &str) -> ScreensAnswer {
    ScreensAnswer::Listed(Box::new(serde_json::from_value(listed(state)).unwrap()))
}

fn listed(state: &str) -> Value {
    json!({ "devices": [{ "id": "phone", "name": "phone", "os": "ios", "state": state }],
            "twin": "here" })
}

fn another() -> DeviceId {
    DeviceId::try_from("web-00000001".to_owned()).unwrap()
}

/// "the devices as their program has them, read at each ask"
#[test]
fn a_list_is_the_keepers_word() {
    let mut rig = Rig::new();
    let conn = rig.here();
    let req = rig.call(conn, "_ai.localix/screens/list", Value::Null);
    assert_eq!(rig.keeper(devices("stopped")), ScreensAsk::List);
    assert_eq!(rig.answers[&req], Ok(listed("stopped")));
    assert_eq!(rig.told, [], "a list is nobody else's news");
}

/// "the right is the one for opening a terminal" (S1)
#[test]
fn a_device_that_may_not_open_a_shell_reaches_none_of_it() {
    let mut rig = Rig::new();
    let conn = rig.client(1, another(), Decision::Deny);
    for what in ["list", "start", "stop", "install", "create", "open"] {
        let method = format!("_ai.localix/screens/{what}");
        let req = rig.call(conn, &method, json!({ "id": "phone", "os": "ios" }));
        assert_eq!(
            rig.answers[&req].as_ref().unwrap_err().0,
            ACCESS_REFUSED,
            "{what}"
        );
    }
    assert_eq!(rig.asked, [], "the keeper heard nothing");
}

/// "one start however many ask; told as it begins and as it ends, to those who may use them"
#[test]
fn a_start_is_one_and_every_client_that_may_hears_it() {
    let mut rig = Rig::new();
    let (one, two) = (rig.here(), rig.client(2, another(), Decision::Allow));
    rig.client(3, DeviceId::browser(), Decision::Deny);
    rig.listed(one);
    let first = rig.screens(one, "start", "phone");
    let second = rig.screens(two, "start", "phone");
    let starting = listed("starting");
    assert_eq!(rig.told, [(one, starting.clone()), (two, starting.clone())]);
    assert_eq!(rig.asked.len(), 1);
    assert!(!rig.answers.contains_key(&first), "answered once it is up");

    // A list meanwhile says so too, though the program itself has it stopped.
    let list = rig.call(two, "_ai.localix/screens/list", json!({}));
    let start = rig.asked.remove(0);
    rig.keeper(devices("stopped"));
    assert_eq!(rig.answers[&list], Ok(starting));

    rig.told.clear();
    rig.feed(Input::Screens(start.0, devices("running")));
    for req in [first, second] {
        assert_eq!(rig.answers[&req], Ok(json!({})));
    }
    let running = listed("running");
    assert_eq!(rig.told, [(one, running.clone()), (two, running)]);
}

/// "a start that fails is stopped again for everyone, and may be asked again"
#[test]
fn a_start_refused_says_why_and_leaves_the_device_as_it_was() {
    let mut rig = Rig::new();
    let conn = rig.here();
    rig.listed(conn);
    let req = rig.screens(conn, "start", "phone");
    let call = rig.keeper(ScreensAnswer::Refused("no simulator here".to_owned()));
    assert!(matches!(call, ScreensAsk::Start(_)));
    let why = (-32600, json!({ "reason": "no simulator here" }));
    assert_eq!(rig.answers[&req], Err(why));
    assert_eq!(rig.told.last().unwrap().1, listed("stopped"));
    rig.screens(conn, "start", "phone");
    assert_eq!(rig.asked.len(), 1, "asked anew");
}

/// "made, then started like any other, told by `changed`": one device however many ask for one of a
/// system, its name the answer, its start already under way and one with any asked for by name.
#[test]
fn a_device_is_made_once_and_started() {
    let mut rig = Rig::new();
    let (one, two) = (rig.here(), rig.client(2, another(), Decision::Allow));
    let create = |rig: &mut Rig, conn, os: &str| {
        rig.call(conn, "_ai.localix/screens/create", json!({ "os": os }))
    };
    let asked = [one, two].map(|conn| create(&mut rig, conn, "ios"));
    create(&mut rig, one, "linux");
    assert_eq!(rig.asked.len(), 2, "one of each system");
    let phone = ScreenId::try_from("phone".to_owned()).unwrap();
    let ScreensAnswer::Listed(made) = devices("stopped") else {
        panic!("devices")
    };
    let call = rig.keeper(ScreensAnswer::Created(phone.clone(), made));
    assert_eq!(call, ScreensAsk::Create(ScreenOs::Ios));
    for req in asked {
        assert_eq!(rig.answers[&req], Ok(json!({ "id": "phone" })));
    }
    let starting = listed("starting");
    assert_eq!(rig.told, [(one, starting.clone()), (two, starting)]);

    // Who asks for its start hears how the one under way ended.
    let start = rig.screens(two, "start", "phone");
    assert_eq!(
        rig.keeper(devices("stopped")),
        ScreensAsk::Create(ScreenOs::Linux)
    );
    assert_eq!(rig.asked.len(), 1, "one start");
    let call = rig.keeper(ScreensAnswer::Refused("no runtime".to_owned()));
    assert_eq!(call, ScreensAsk::Start(phone));
    assert_eq!(
        rig.answers[&start],
        Err((-32600, json!({ "reason": "no runtime" })))
    );
}

/// "what it needs and is not there comes back as the program's own words"; a Mac is not made here.
#[test]
fn a_device_not_made_says_why_and_may_be_asked_again() {
    let mut rig = Rig::new();
    let conn = rig.here();
    let mac = rig.call(conn, "_ai.localix/screens/create", json!({ "os": "macos" }));
    assert_eq!(rig.answers[&mac].as_ref().unwrap_err().0, -32602);
    for _ in 0..2 {
        let req = rig.call(conn, "_ai.localix/screens/create", json!({ "os": "ios" }));
        rig.keeper(ScreensAnswer::Refused("needs Xcode".to_owned()));
        let why = (-32600, json!({ "reason": "needs Xcode" }));
        assert_eq!(rig.answers[&req], Err(why));
    }
    assert_eq!(rig.told, []);
}

/// "stopped or deleted, told, then answered", or why it was not
#[test]
fn a_device_stopped_or_deleted_is_told_and_answered() {
    let phone = ScreenId::try_from("phone".to_owned()).unwrap();
    for (method, asks) in [
        ("stop", ScreensAsk::Stop(phone.clone())),
        ("remove", ScreensAsk::Remove(phone)),
    ] {
        let mut rig = Rig::new();
        let conn = rig.here();
        let req = rig.screens(conn, method, "phone");
        assert_eq!(rig.keeper(devices("stopped")), asks);
        assert_eq!(rig.answers[&req], Ok(json!({})));
        assert_eq!(rig.told, [(conn, listed("stopped"))]);
        let req = rig.screens(conn, method, "phone");
        rig.keeper(ScreensAnswer::Refused("no twin named phone".to_owned()));
        let why = (-32600, json!({ "reason": "no twin named phone" }));
        assert_eq!(rig.answers[&req], Err(why));
    }
}

/// "an address of the loopback is for a client on this machine alone"
#[test]
fn an_address_is_given_on_this_machine_only() {
    let mut rig = Rig::new();
    let (here, away) = (rig.here(), rig.client(2, another(), Decision::Allow));
    let refused = rig.screens(away, "open", "phone");
    let (code, data) = rig.answers[&refused].clone().unwrap_err();
    assert_eq!(
        (code, &data["reason"]),
        (ACCESS_REFUSED, &json!("not-here"))
    );
    let req = rig.screens(here, "open", "phone");
    let url = "ws://127.0.0.1:5/name".to_owned();
    rig.keeper(ScreensAnswer::Opened(url.clone()));
    assert_eq!(rig.answers[&req], Ok(json!({ "url": url })));
}

/// "a name that could be an option of the program is no device" (S3)
#[test]
fn a_name_that_is_no_plain_word_is_invalid_params() {
    let mut rig = Rig::new();
    let conn = rig.here();
    let req = rig.screens(conn, "stop", "--force");
    assert_eq!(rig.answers[&req].as_ref().unwrap_err().0, -32602);
    assert_eq!(rig.asked, []);
}

/// "localixd fetches twin by itself when a person first asks": one download however many ask, its
/// bytes told to all who may use the devices, and the devices once it is there.
#[test]
fn the_program_is_downloaded_once_and_its_bytes_are_told() {
    let mut rig = Rig::new();
    let (one, two) = (rig.here(), rig.client(2, another(), Decision::Allow));
    rig.call(one, "_ai.localix/screens/list", json!({}));
    let missing = json!({ "devices": [], "twin": "missing", "size": 900 });
    rig.keeper(ScreensAnswer::Listed(Box::new(
        serde_json::from_value(missing).unwrap(),
    )));
    let asked = [one, two].map(|conn| rig.call(conn, "_ai.localix/screens/install", json!({})));
    assert_eq!(rig.asked.len(), 1);
    rig.told.clear();
    rig.feed(Input::ScreensComing(300, Some(900)));
    let coming = json!({ "devices": [], "twin": "coming", "received": 300, "size": 900 });
    assert_eq!(rig.told, [(one, coming.clone()), (two, coming)]);
    assert_eq!(rig.keeper(devices("stopped")), ScreensAsk::Install);
    for req in asked {
        assert_eq!(rig.answers[&req], Ok(json!({})));
    }
    assert_eq!(rig.told.last().unwrap().1, listed("stopped"));

    // Bytes told late, after the download ended, are nobody's news.
    rig.told.clear();
    rig.feed(Input::ScreensComing(900, Some(900)));
    assert_eq!(rig.told, []);
}
