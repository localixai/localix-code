//! A harness's sign-in in a terminal: the flow it runs by, asked for or chosen by where the
//! client is (a client on this machine signs in by its browser, one elsewhere by a code), and
//! the terminal kept to the connection that opened it (S1): no other connection lists, views,
//! reads or types into it, the owner's own other connection included, and it ends with its
//! opener's connection.

use std::collections::BTreeMap;

use localixd_contracts::access::{Capability, Decision, Decisions, DeviceGrant};
use localixd_contracts::ext::harnesses::{HarnessSource, HarnessStateKind, HarnessSummary};
use localixd_contracts::ext::sign_in::AuthFlow;
use localixd_contracts::frame::{ReqId, ToHarness};
use localixd_contracts::ids::{DeviceId, HarnessId};
use serde_json::{Value, json};

use super::rig::Rig;
use crate::effect::Effect;
use crate::harnesses::{Checked, FlowChange, HarnessEntry, Launch, Pool, SignInRule};
use crate::io::TerminalCall;
use crate::machine::{self, Caller};
use crate::{ConnId, Speaks, World};

/// Connection 1 is this machine (`local`); 2 a phone allowed everything; 3 allowed nothing.
const HERE: u64 = 1;
const PHONE: u64 = 2;
const OTHER_HERE: u64 = 4;

fn harness() -> HarnessId {
    HarnessId::try_from("agent".to_owned()).unwrap()
}

/// A harness whose terminal method `login` signs in by the browser as given, and by a device
/// code with `--device-code`.
fn entry() -> HarnessEntry {
    HarnessEntry {
        summary: HarnessSummary {
            id: harness(),
            name: "Agent".to_owned(),
            description: None,
            icon: None,
            state: HarnessStateKind::Ready.into(),
            source: Some(HarnessSource::Config.into()),
        },
        launch: Some(Launch {
            argv: vec!["/opt/agent".to_owned(), "--acp".to_owned()],
            env: BTreeMap::new(),
        }),
        sessions_dir: None,
        checked: Checked {
            sign_in: vec![SignInRule {
                method: "login".to_owned(),
                declared: None,
                flow: Some(AuthFlow::Browser),
                variants: vec![FlowChange {
                    flow: AuthFlow::Device,
                    args: vec!["--device-code".to_owned()],
                    env: BTreeMap::new(),
                }],
            }],
            ..Checked::default()
        },
    }
}

/// The rig with the harness started and its methods said.
fn rig() -> Rig {
    let mut rig = Rig::new();
    let mut world = World::new("0".to_owned(), Pool::new(vec![entry()], None), 7, 0);
    let phone = DeviceGrant {
        device: DeviceId::try_from("phone".to_owned()).unwrap(),
        name: "phone".to_owned(),
        decisions: Decisions::all(Decision::Allow),
        ..DeviceGrant::owner()
    };
    let stranger = DeviceGrant {
        device: DeviceId::try_from("stranger".to_owned()).unwrap(),
        decisions: Decisions::all(Decision::Deny),
        ..DeviceGrant::owner()
    };
    for (conn, grant) in [
        (HERE, DeviceGrant::owner()),
        (PHONE, phone),
        (3, stranger),
        (OTHER_HERE, DeviceGrant::owner()),
    ] {
        world.peers.open(ConnId::new(conn), grant);
        world
            .peers
            .initialized(ConnId::new(conn), Speaks::Extension);
    }
    let from = Caller {
        conn: ConnId::new(HERE),
        req: ReqId::new(999),
    };
    let waiting = machine::Waiting::Auth(crate::auth::Waiting::Forward(from));
    world
        .ask_harness(&harness(), "auth/status", json!({}), waiting)
        .unwrap();
    let conn = (world.out.iter())
        .find_map(|effect| {
            let Effect::Harness(conn, ToHarness::Initialize { ask, .. }) = effect else {
                return None;
            };
            Some((*conn, *ask))
        })
        .unwrap();
    world.asks.remove(&conn.1);
    world.out.clear();
    let methods =
        json!([{ "type": "terminal", "methodId": "login", "name": "Log in", "args": ["login"] }]);
    world.initialized(conn.0, Ok(json!({ "authMethods": methods })));
    world.out.clear();
    world.asks.clear();
    rig.world = world;
    rig.terminals.start_in(Some("/home".to_owned()));
    rig
}

fn open(rig: &mut Rig, conn: u64, flow: Option<&str>) -> Result<Value, i32> {
    let mut params = json!({
        "source": { "kind": "signIn", "harnessId": "agent", "methodId": "login" },
        "cols": 80,
        "rows": 24,
    });
    if let Some(flow) = flow {
        params["flow"] = json!(flow);
    }
    rig.call(conn, "_ai.localix/terminals/open", params)
}

/// The argv the PTY was last asked to run.
fn ran(rig: &Rig) -> String {
    let Some(TerminalCall::Open(open)) = rig.pty.last() else {
        panic!("no terminal opened")
    };
    open.argv.join(" ")
}

#[test]
fn a_client_here_signs_in_by_the_browser_and_one_away_by_a_code() {
    let mut rig = rig();
    let answer = open(&mut rig, HERE, None).unwrap();
    assert_eq!(answer["flow"], "browser");
    assert_eq!(ran(&rig), "/opt/agent --acp login");
    let answer = open(&mut rig, PHONE, None).unwrap();
    assert_eq!(answer["flow"], "device");
    assert_eq!(ran(&rig), "/opt/agent --acp login --device-code");
}

#[test]
fn a_flow_asked_for_runs_when_declared_and_is_refused_otherwise() {
    let mut rig = rig();
    let answer = open(&mut rig, PHONE, Some("browser")).unwrap();
    assert_eq!(answer["flow"], "browser");
    assert_eq!(ran(&rig), "/opt/agent --acp login");
    assert_eq!(open(&mut rig, HERE, Some("paste")), Err(-32602));
    let shell = json!({ "source": { "kind": "shell" }, "cwd": "/w", "cols": 80, "rows": 24, "flow": "device" });
    assert_eq!(
        rig.call(HERE, "_ai.localix/terminals/open", shell),
        Err(-32602)
    );
}

#[test]
fn a_sign_in_closed_is_told_its_opening_connection_alone() {
    let mut rig = rig();
    let follow = "_ai.localix/terminals/follow";
    assert_eq!(rig.call(OTHER_HERE, follow, json!({})), Ok(json!({})));
    let answer = open(&mut rig, HERE, None).unwrap();
    let id = serde_json::from_value(answer["terminalId"].clone()).unwrap();
    let ended = crate::io::TerminalEvent::Exited(crate::input::Ended::CLOSED);
    rig.terminals.heard(&mut rig.world, &id, ended);
    // The rig fails on a word to a connection past the third.
    rig.settle();
    assert_eq!(rig.exits, vec![(HERE, json!({ "closed": true }))]);
}

#[test]
fn a_sign_in_is_its_opening_connections_alone() {
    let mut rig = rig();
    let answer = open(&mut rig, PHONE, None).unwrap();
    let id = answer["terminalId"].clone();
    let at = json!({ "terminalId": id });
    // The owner's device, on this machine and on another connection, may sign the harness in,
    // yet reaches none of this one: not in its list, no screen, no text, no keys.
    for conn in [HERE, OTHER_HERE] {
        let listed = rig
            .call(conn, "_ai.localix/terminals/list", json!({}))
            .unwrap();
        assert_eq!(listed["terminals"], json!([]), "{conn}");
        for method in ["attach", "text", "snapshot"] {
            let method = format!("_ai.localix/terminals/{method}");
            assert_eq!(rig.call(conn, &method, at.clone()), Err(-32003), "{method}");
        }
        let typed = json!({ "terminalId": id, "events": [{ "type": "text", "text": "x" }] });
        let input = "_ai.localix/terminals/input";
        assert_eq!(rig.call(conn, input, typed), Err(-32003));
    }
    assert!(rig.sent.is_empty(), "nothing was typed into it");
    let listed = rig
        .call(PHONE, "_ai.localix/terminals/list", json!({}))
        .unwrap();
    assert_eq!(listed["terminals"].as_array().unwrap().len(), 1);
    // Its opener gone, its program is ended: nobody may reach it any more.
    rig.pty.clear();
    machine::Machine::closed(&mut rig.terminals, &mut rig.world, ConnId::new(PHONE));
    let closes = (rig.world.out.iter())
        .filter(|effect| matches!(effect, Effect::Terminal(TerminalCall::Close(_))))
        .count();
    assert_eq!(closes, 1);
}

/// The phone's grant denies signing in from now on.
fn lower(rig: &mut Rig) {
    let phone = ConnId::new(PHONE);
    let mut lowered = rig.world.peers().get(phone).unwrap().grant().clone();
    lowered.decisions = (lowered.decisions).with(Capability::AgentsLogin, Decision::Deny);
    rig.world.peers.regrant(phone, lowered.clone());
    let grants = [DeviceGrant::owner(), lowered];
    rig.terminals.regranted(&mut rig.world, &grants);
}

/// "an ended sign-in is reread by the connection that opened it only while its grant does not
/// deny signing in"
#[test]
fn an_ended_sign_in_is_refused_its_opener_once_the_grant_denies_it() {
    let mut rig = rig();
    let answer = open(&mut rig, PHONE, None).unwrap();
    let id = serde_json::from_value(answer["terminalId"].clone()).unwrap();
    rig.ends(&id, 0);
    let at = json!({ "terminalId": id });
    let text = rig.call(PHONE, "_ai.localix/terminals/text", at.clone());
    assert!(text.is_ok(), "reread while it may: {text:?}");
    lower(&mut rig);
    for method in ["attach", "text", "snapshot"] {
        let method = format!("_ai.localix/terminals/{method}");
        assert_eq!(
            rig.call(PHONE, &method, at.clone()),
            Err(-32003),
            "{method}"
        );
    }
}

/// "a sign-in closed because its opener is refused it is still told that connection closed, so
/// its client lets the pane go"
#[test]
fn a_sign_in_closed_by_a_grant_is_told_its_opener() {
    let mut rig = rig();
    let answer = open(&mut rig, PHONE, None).unwrap();
    let id = serde_json::from_value(answer["terminalId"].clone()).unwrap();
    lower(&mut rig);
    let ended = crate::io::TerminalEvent::Exited(crate::input::Ended::CLOSED);
    rig.terminals.heard(&mut rig.world, &id, ended);
    rig.settle();
    assert_eq!(rig.exits, vec![(PHONE, json!({ "closed": true }))]);
}
