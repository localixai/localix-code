//! The daemon itself (`_ai.localix/daemon/info`, `logs`, `logs/follow` and `log`): its facts as the
//! shell read them with the core's own version, start, protocol and whether it can restart; the
//! last lines of its log as asked (how many, of which level), a read that fails answered `-32603`;
//! the log followed by event, asked of the shell only while some connection follows and told to
//! those alone, until each stops or closes; and every call refused `-32003` to a device without
//! `devices.manage`. The core in process, the shell's reads answered by the test.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    reason = "test code: a broken expectation is the test's failure"
)]

use std::collections::BTreeMap;

use localixd_contracts::access::{Capability, Decision, DeviceGrant};
use localixd_contracts::ext::daemon::{
    DaemonProgram, DaemonStore, LOG_LINES_DEFAULT, LogEntry, LogLevel, ProgramPlace,
};
use localixd_contracts::frame::{AskId, Inbound, ReqId, ToClient};
use localixd_contracts::time::Now;
use localixd_contracts::wire::Count;
use localixd_core::{
    Boot, ClientEvent, ConnId, Core, DaemonFacts, Effect, Input, LogAsk, LogTail, ReadAnswer,
    ReadCall, Restart,
};
use serde_json::{Value, json};

const INFO: &str = "_ai.localix/daemon/info";
const LOGS: &str = "_ai.localix/daemon/logs";
const FOLLOW: &str = "_ai.localix/daemon/logs/follow";
const LOG: &str = "_ai.localix/daemon/log";

/// A core with no harness, the reads it asks for and what each client was sent.
struct Rig {
    core: Core,
    conns: u64,
    reqs: u64,
    answers: BTreeMap<ReqId, Result<Value, i32>>,
    notes: BTreeMap<ConnId, Vec<Value>>,
    reads: Vec<(AskId, ReadCall)>,
    follow: Vec<bool>,
}

impl Rig {
    fn new(restart: Restart) -> Self {
        let boot = Boot {
            version: "9.9.9".to_owned(),
            harnesses: Vec::new(),
            default_harness: None,
            harness_idle_ms: localixd_core::harnesses::IDLE_MS,
            seed: 5,
            wall_ms: 1_764_288_000_000,
            access: localixd_core::access::Settings::default(),
            facts: BTreeMap::new(),
            learn_in: None,
            limits: BTreeMap::new(),
            rules: BTreeMap::new(),
            listed: Vec::new(),
            leftover: Vec::new(),
        };
        Self {
            core: Core::new(boot).with_restart(restart),
            conns: 0,
            reqs: 0,
            answers: BTreeMap::new(),
            notes: BTreeMap::new(),
            reads: Vec::new(),
            follow: Vec::new(),
        }
    }

    fn feed(&mut self, input: Input) {
        let effects: Vec<Effect> = self.core.on(Now::from_millis(7_000), input).collect();
        for effect in effects {
            match effect {
                Effect::Client(_, ToClient::Answer { req, result }) => {
                    let result = result.map(|json| json.value());
                    self.answers
                        .insert(req, result.map_err(|error| i32::from(error.code)));
                }
                Effect::Client(
                    conn,
                    ToClient::Notify {
                        method: LOG,
                        params,
                    },
                ) => {
                    self.notes.entry(conn).or_default().push(params.value());
                }
                Effect::Read(ask, call) => self.reads.push((ask, call)),
                Effect::FollowLog(on) => self.follow.push(on),
                Effect::Client(..)
                | Effect::CloseClient(_)
                | Effect::Spawn(_)
                | Effect::Harness(..)
                | Effect::Stop(_)
                | Effect::Store(..)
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
                | Effect::Mcp(..) => {}
            }
        }
    }

    fn client_of(&mut self, grant: DeviceGrant) -> ConnId {
        self.conns += 1;
        let conn = ConnId::new(self.conns);
        self.feed(Input::Client(conn, ClientEvent::Opened(Box::new(grant))));
        let caps = json!({ "_meta": localixd_contracts::meta::advertisement() });
        let hello = json!({ "protocolVersion": 2, "capabilities": caps,
                            "info": { "name": "t", "version": "0" } });
        self.request(conn, "initialize", hello);
        conn
    }

    fn client(&mut self) -> ConnId {
        self.client_of(DeviceGrant::owner())
    }

    fn request(&mut self, conn: ConnId, method: &str, params: Value) -> ReqId {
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

    fn answer(&self, req: ReqId) -> Result<Value, i32> {
        self.answers.get(&req).cloned().unwrap()
    }

    /// The one read asked since the last, taken.
    fn read(&mut self) -> (AskId, ReadCall) {
        assert_eq!(self.reads.len(), 1, "{:?}", self.reads);
        self.reads.remove(0)
    }
}

fn facts() -> DaemonFacts {
    DaemonFacts {
        pid: Count::constant::<321>(),
        folder: "/h/.localixd".to_owned(),
        log_file: Some("/h/.localixd/daemon.log".to_owned()),
        socket: Some("/h/.localixd/daemon.sock".to_owned()),
        tcp: Some("127.0.0.1:7777".to_owned()),
        store: DaemonStore {
            path: "/h/.localixd/daemon.db".to_owned(),
            format: Count::constant::<3>(),
            bytes: Count::constant::<8192>(),
        },
        link: None,
        program: DaemonProgram {
            path: "/h/.localixd/bin/localixd".to_owned(),
            place: ProgramPlace::Own.into(),
        },
    }
}

/// The person at the machine, with `devices.manage` decided so.
fn managing(decision: Decision) -> DeviceGrant {
    let decisions = DeviceGrant::owner().decisions;
    DeviceGrant {
        decisions: decisions.with(Capability::DevicesManage, decision),
        ..DeviceGrant::owner()
    }
}

#[test]
fn info_is_the_shells_facts_with_the_cores_own() {
    let mut rig = Rig::new(Restart::Replaces);
    let me = rig.client();
    let req = rig.request(me, INFO, json!({}));
    let (ask, call) = rig.read();
    assert_eq!(call, ReadCall::Daemon);
    rig.feed(Input::Read(ask, ReadAnswer::Daemon(Ok(Box::new(facts())))));
    let info = rig.answer(req).unwrap();
    assert_eq!(info["daemon"]["version"], "9.9.9");
    assert_eq!(info["daemon"]["uptimeSeconds"], 7);
    assert_eq!(info["protocol"], localixd_contracts::meta::LOCALIX_PROTOCOL);
    assert_eq!(info["pid"], 321);
    assert_eq!(info["tcp"], "127.0.0.1:7777");
    assert_eq!(info["store"]["format"], 3);
    assert_eq!(info["program"]["place"], "own");
    assert_eq!(info["restartable"], true);
    assert!(info.get("link").is_none());

    let mut embedded = Rig::new(Restart::default());
    let me = embedded.client();
    let req = embedded.request(me, INFO, json!({}));
    let (ask, _) = embedded.read();
    embedded.feed(Input::Read(ask, ReadAnswer::Daemon(Ok(Box::new(facts())))));
    assert_eq!(embedded.answer(req).unwrap()["restartable"], false);
}

#[test]
fn logs_ask_the_shell_for_the_lines_and_level_asked() {
    let mut rig = Rig::new(Restart::default());
    let me = rig.client();
    let req = rig.request(me, LOGS, json!({}));
    let (ask, call) = rig.read();
    let default = usize::try_from(LOG_LINES_DEFAULT).unwrap();
    assert_eq!(
        call,
        ReadCall::Log(LogAsk {
            lines: default,
            least: None
        })
    );
    let entries = vec![LogEntry::Text {
        text: "boom".into(),
    }];
    let tail = LogTail {
        file: Some("/h/daemon.log".into()),
        entries,
    };
    rig.feed(Input::Read(ask, ReadAnswer::Log(Ok(tail))));
    assert_eq!(
        rig.answer(req).unwrap(),
        json!({ "entries": [{ "kind": "text", "text": "boom" }], "file": "/h/daemon.log" })
    );

    rig.request(me, LOGS, json!({ "lines": 2000, "level": "info" }));
    let (ask, call) = rig.read();
    let least = Some(LogLevel::Info);
    assert_eq!(call, ReadCall::Log(LogAsk { lines: 2000, least }));
    let req = rig.reqs;
    rig.feed(Input::Read(ask, ReadAnswer::Log(Err("denied".into()))));
    assert_eq!(rig.answer(ReqId::new(req)), Err(-32603));

    for bad in [
        json!({ "lines": 0 }),
        json!({ "lines": 2001 }),
        json!({ "level": "error" }),
    ] {
        let req = rig.request(me, LOGS, bad);
        assert_eq!(rig.answer(req), Err(-32602));
    }
    assert!(rig.reads.is_empty(), "nothing is read for a call refused");
}

#[test]
fn the_log_is_followed_by_event_and_told_to_followers_alone() {
    let mut rig = Rig::new(Restart::default());
    let (one, two, other) = (rig.client(), rig.client(), rig.client());
    rig.feed(Input::Logged {
        lines: vec!["unheard".into()],
        missed: 0,
    });
    assert!(rig.notes.is_empty(), "nobody follows: nothing is told");

    rig.request(one, FOLLOW, json!({ "on": true }));
    rig.request(two, FOLLOW, json!({ "on": true }));
    assert_eq!(rig.follow, [true], "the shell is asked once");
    let line =
        r#"{"at":"2026-12-08T10:00:00.000Z","level":"warn","event":"link.down","error":"x"}"#;
    rig.feed(Input::Logged {
        lines: vec![line.into(), "plain".into()],
        missed: 3,
    });
    let told = json!({
        "entries": [
            { "kind": "line", "at": "2026-12-08T10:00:00.000Z", "level": "warn",
              "event": "link.down", "fields": { "error": "x" } },
            { "kind": "text", "text": "plain" },
        ],
        "missed": 3,
    });
    assert_eq!(rig.notes.get(&one), Some(&vec![told.clone()]));
    assert_eq!(rig.notes.get(&two), Some(&vec![told]));
    assert!(!rig.notes.contains_key(&other));

    rig.request(one, FOLLOW, json!({ "on": false }));
    assert_eq!(rig.follow, [true], "one still follows");
    rig.feed(Input::from_client(two, Inbound::Closed));
    assert_eq!(rig.follow, [true, false], "nobody follows: the shell stops");
    rig.notes.clear();
    rig.feed(Input::Logged {
        lines: vec!["late".into()],
        missed: 0,
    });
    assert!(rig.notes.is_empty());
}

/// "a follower is told the log while its device may manage devices, or asks to: one lowered out of
/// it hears no more on the connection it has open, and hears again once it may"
#[test]
fn a_follower_that_may_manage_devices_no_more_hears_nothing() {
    let mut rig = Rig::new(Restart::default());
    let me = rig.client();
    rig.request(me, FOLLOW, json!({ "on": true }));
    for (decision, heard) in [
        (Decision::Deny, 0),
        (Decision::Ask, 1),
        (Decision::Allow, 1),
    ] {
        rig.feed(Input::Grants(vec![managing(decision)]));
        rig.notes.clear();
        rig.feed(Input::Logged {
            lines: vec!["after".into()],
            missed: 0,
        });
        let told = rig.notes.get(&me).map_or(0, Vec::len);
        assert_eq!(told, heard, "{decision:?}");
    }
}

#[test]
fn a_device_without_devices_manage_reaches_none_of_them() {
    let mut rig = Rig::new(Restart::Replaces);
    let guest = rig.client_of(managing(Decision::Deny));
    for (method, params) in [
        (INFO, json!({})),
        ("_ai.localix/daemon/restart", json!({})),
        (LOGS, json!({})),
        (FOLLOW, json!({ "on": true })),
    ] {
        let req = rig.request(guest, method, params);
        assert_eq!(rig.answer(req), Err(-32003), "{method}");
    }
    assert!(rig.reads.is_empty() && rig.follow.is_empty());
    assert!(!rig.core.restarting());
}
