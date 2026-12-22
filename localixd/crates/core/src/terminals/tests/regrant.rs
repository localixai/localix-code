//! A grant changed under a viewer (B7): a connection whose device may no longer reach a terminal
//! (a shell its device lost) hears none of its frames from then on, as every frame is sent only
//! to the viewers that may reach it now. The opener's own device is held to its grant as any
//! other: refused what opening needed, it reaches the terminal no more, while an agent's program
//! goes on for the devices that may; asked for it, it keeps what it was let open (S1).

use std::collections::BTreeMap;

use localixd_contracts::access::{Capability, Decision, Decisions, DeviceGrant};
use localixd_contracts::ext::harnesses::{HarnessSource, HarnessStateKind, HarnessSummary};
use localixd_contracts::ids::{DeviceId, HarnessId, TerminalId};
use serde_json::{Value, json};

use super::rig::Rig;
use crate::harnesses::{Checked, HarnessEntry, Launch, Pool};
use crate::io::{Bytes, TerminalEvent};
use crate::{ConnId, Speaks, World};

/// The device that opens, and the person's own at the machine.
const PHONE: u64 = 1;
const HERE: u64 = 2;

fn phone(decisions: Decisions, folders: Option<&[&str]>) -> DeviceGrant {
    DeviceGrant {
        device: DeviceId::try_from("phone".to_owned()).unwrap(),
        name: "phone".to_owned(),
        decisions,
        folders: folders.map(|all| all.iter().map(|&folder| folder.to_owned()).collect()),
        ..DeviceGrant::local()
    }
}

/// The rig with an agent that has a command of its own for a terminal, and the phone let in as
/// `grant` says.
fn with_agent(grant: DeviceGrant) -> Rig {
    let entry = HarnessEntry {
        summary: HarnessSummary {
            id: HarnessId::try_from("agent".to_owned()).unwrap(),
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
            terminal: Some(vec!["/opt/agent".to_owned()]),
            ..Checked::default()
        },
    };
    let mut rig = Rig::new();
    rig.world = World::new("0".to_owned(), Pool::new(vec![entry], None), 7, 0);
    for (conn, grant) in [(PHONE, grant), (HERE, DeviceGrant::local())] {
        let conn = ConnId::new(conn);
        rig.world.peers.open(conn, grant);
        rig.world.peers.initialized(conn, Speaks::Extension);
    }
    rig
}

/// The phone opens a terminal of `source`.
fn opens(rig: &mut Rig, source: &Value) -> TerminalId {
    let params = json!({"source": source, "cwd": "/w", "cols": 20, "rows": 5});
    let said = rig.call(PHONE, "_ai.localix/terminals/open", params);
    let id = serde_json::from_value(said.unwrap()["terminalId"].clone()).unwrap();
    rig.flush();
    id
}

/// The phone's grant is `grant` from now on.
fn regrant(rig: &mut Rig, grant: DeviceGrant) {
    let grants = [DeviceGrant::local(), grant.clone()];
    rig.world.peers.regrant(ConnId::new(PHONE), grant);
    rig.terminals.regranted(&mut rig.world, &grants);
}

/// `x` typed into the terminal from `conn`.
fn types(rig: &mut Rig, conn: u64, id: &TerminalId) -> Result<Value, i32> {
    let typed = json!({"terminalId": id, "events": [{"type": "text", "text": "x"}]});
    rig.call(conn, "_ai.localix/terminals/input", typed)
}

/// How many terminals `conn` is listed.
fn listed(rig: &mut Rig, conn: u64) -> usize {
    let list = rig.call(conn, "_ai.localix/terminals/list", json!({}));
    list.unwrap()["terminals"].as_array().unwrap().len()
}

fn output(rig: &mut Rig, id: &TerminalId, bytes: &[u8]) {
    rig.output(id, bytes);
    rig.flush();
}

#[test]
fn a_viewer_that_lost_its_reach_stops_seeing_the_terminal() {
    let (mut rig, id) = Rig::shell(20, 5);
    let attach = json!({"terminalId": id});
    assert_eq!(
        rig.call(2, "_ai.localix/terminals/attach", attach),
        Ok(json!({}))
    );
    let attached = rig.frames.len();
    output(&mut rig, &id, b"one\r\n");
    assert!(
        rig.frames.len() >= attached + 2,
        "both viewers see the program's output"
    );
    let none = DeviceGrant {
        device: DeviceId::try_from("phone".to_owned()).unwrap(),
        decisions: Decisions::all(Decision::Deny),
        ..DeviceGrant::owner()
    };
    rig.world.peers.regrant(ConnId::new(2), none);
    let narrowed = rig.frames.len();
    output(&mut rig, &id, b"two\r\n");
    assert_eq!(rig.frames.len(), narrowed + 1, "the opener alone sees more");
}

/// "a device whose grant now refuses the person's shell (lowered to `viewer`, say) has its open
/// shell closed; one still allowed keeps it" (B7)
#[test]
fn a_shell_whose_opener_is_refused_it_now_is_closed() {
    use crate::Effect;
    use crate::io::TerminalCall;
    let mut rig = Rig::new();
    let params = json!({"source": {"kind": "shell"}, "cwd": "/w", "cols": 20, "rows": 5});
    let said = rig.call(1, "_ai.localix/terminals/open", params).unwrap();
    let id: TerminalId = serde_json::from_value(said["terminalId"].clone()).unwrap();
    rig.flush();
    let closes = |rig: &mut Rig| {
        let out = std::mem::take(&mut rig.world.out);
        out.iter()
            .filter(
                |effect| matches!(effect, Effect::Terminal(TerminalCall::Close(of)) if *of == id),
            )
            .count()
    };
    rig.terminals
        .regranted(&mut rig.world, &[DeviceGrant::local()]);
    assert_eq!(closes(&mut rig), 0, "still allowed: it stays");
    let viewer = DeviceGrant {
        decisions: Decisions::all(Decision::Deny),
        ..DeviceGrant::local()
    };
    rig.terminals.regranted(&mut rig.world, &[viewer]);
    assert_eq!(closes(&mut rig), 1, "refused now: its shell closes");
}

/// "an agent's terminal is refused the device that opened it once its grant denies what opening
/// it needed, by the capability or by the folder; the program goes on for the person's others"
#[test]
fn an_agents_terminal_is_refused_its_opener_once_the_grant_denies_it() {
    let denied = phone(Decisions::all(Decision::Deny), None);
    let elsewhere = phone(Decisions::all(Decision::Allow), Some(&["/elsewhere"]));
    for narrowed in [denied, elsewhere] {
        let mut rig = with_agent(phone(Decisions::all(Decision::Allow), None));
        let id = opens(&mut rig, &json!({"kind": "harness", "harnessId": "agent"}));
        assert_eq!(listed(&mut rig, PHONE), 1);
        regrant(&mut rig, narrowed);
        let frames = rig.frames.len();
        assert_eq!(types(&mut rig, PHONE, &id), Err(-32003));
        assert!(rig.sent.is_empty(), "nothing was typed into it");
        assert_eq!(listed(&mut rig, PHONE), 0);
        output(&mut rig, &id, b"more\r\n");
        assert_eq!(rig.frames.len(), frames, "nothing more of it is shown");
        assert_eq!(listed(&mut rig, HERE), 1);
        assert_eq!(types(&mut rig, HERE, &id), Ok(json!({})), "it goes on");
    }
}

/// "a device whose grant asks keeps the terminal a manager's yes let it open"
#[test]
fn an_opener_whose_grant_asks_keeps_its_terminal() {
    let asks = Decisions::all(Decision::Allow).with(Capability::SessionsStart, Decision::Ask);
    let mut rig = with_agent(phone(asks.clone(), None));
    let id = opens(&mut rig, &json!({"kind": "harness", "harnessId": "agent"}));
    assert_eq!(types(&mut rig, PHONE, &id), Ok(json!({})));
    regrant(&mut rig, phone(asks, None));
    assert_eq!(types(&mut rig, PHONE, &id), Ok(json!({})));
}

/// "an ended terminal is reread by its opener only while the grant does not deny it"
#[test]
fn an_ended_terminal_is_refused_its_opener_once_the_grant_denies_it() {
    let mut rig = with_agent(phone(Decisions::all(Decision::Allow), None));
    let id = opens(&mut rig, &json!({"kind": "shell"}));
    output(&mut rig, &id, b"kept\r\n");
    rig.ends(&id, 0);
    regrant(&mut rig, phone(Decisions::all(Decision::Deny), None));
    let at = json!({"terminalId": id});
    assert_eq!(
        rig.call(PHONE, "_ai.localix/terminals/text", at),
        Err(-32003)
    );
    assert_eq!(listed(&mut rig, PHONE), 0);
}

/// "a shell closed because its opener is refused it is still told that device closed, so its
/// client lets the pane go; no other way is anything of it told"
#[test]
fn a_shell_closed_by_a_grant_is_told_its_opener() {
    let mut rig = with_agent(phone(Decisions::all(Decision::Allow), None));
    let id = opens(&mut rig, &json!({"kind": "shell"}));
    regrant(&mut rig, phone(Decisions::all(Decision::Deny), None));
    let ended = TerminalEvent::Exited(crate::input::Ended::CLOSED);
    rig.terminals.heard(&mut rig.world, &id, ended);
    rig.settle();
    assert_eq!(rig.exits, vec![(PHONE, json!({"closed": true}))]);
}

/// "an open whose permission is taken away while its folder is read is refused, and nothing is
/// started; one the grant still asks for, let through by a manager's yes, opens"
#[test]
fn an_open_refused_while_its_folder_is_read_starts_nothing() {
    let all = |decision| phone(Decisions::all(decision), None);
    let elsewhere = phone(Decisions::all(Decision::Allow), Some(&["/elsewhere"]));
    let no_role = DeviceGrant::no_role(all(Decision::Deny).device, "phone".to_owned());
    for source in [
        json!({"kind": "shell"}),
        json!({"kind": "harness", "harnessId": "agent"}),
    ] {
        for (now, opens) in [
            (all(Decision::Deny), false),
            (elsewhere.clone(), false),
            (no_role.clone(), false),
            (all(Decision::Ask), true),
        ] {
            let mut rig = with_agent(all(Decision::Allow));
            let params = json!({"source": source, "cwd": "/real/w", "cols": 20, "rows": 5});
            rig.begin(PHONE, "_ai.localix/terminals/open", params);
            regrant(&mut rig, now);
            let answers = rig.settle();
            assert_eq!(answers.len(), 1, "answered once: {answers:?}");
            if opens {
                assert!(answers[0].is_ok(), "{answers:?}");
            } else {
                assert_eq!(answers, vec![Err(-32003)], "{source}");
            }
            assert_eq!(rig.pty.len(), usize::from(opens), "{source}");
            assert_eq!(listed(&mut rig, HERE), usize::from(opens), "{source}");
        }
    }
}

/// "a wait still open on a terminal is refused once its device's grant denies the terminal: what
/// comes on the screen, how a command ends and the time alone tell that device nothing, while
/// another device's wait goes on"
#[test]
fn a_wait_is_refused_once_the_grant_denies_its_terminal() {
    for until in [
        json!({"kind": "text", "text": "secret"}),
        json!({"kind": "exited"}),
        json!({"kind": "settled", "text": "secret"}),
    ] {
        let mut rig = with_agent(phone(Decisions::all(Decision::Allow), None));
        let id = opens(&mut rig, &json!({"kind": "harness", "harnessId": "agent"}));
        let params = json!({"terminalId": id, "for": until, "timeoutMs": 60_000});
        for conn in [PHONE, HERE] {
            let wait = "_ai.localix/terminals/wait";
            assert_eq!(rig.send(conn, wait, params.clone()), [], "{until}");
        }
        regrant(&mut rig, phone(Decisions::all(Decision::Ask), None));
        assert_eq!(rig.settle(), [], "{until}: its opener keeps it on an ask");
        regrant(&mut rig, phone(Decisions::all(Decision::Deny), None));
        assert_eq!(rig.settle(), [Err(-32003)], "{until}");
        let secret = TerminalEvent::Output(Bytes::new(b"secret\r\n".to_vec()));
        rig.terminals.heard(&mut rig.world, &id, secret);
        let mut answers = rig.ends(&id, 0);
        answers.extend(rig.flush_answers());
        assert_eq!(answers.len(), 1, "{until}: the other's alone: {answers:?}");
        assert_eq!(answers[0].as_ref().unwrap()["met"], true, "{until}");
    }
}
