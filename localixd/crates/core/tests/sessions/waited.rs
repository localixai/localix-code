//! What waits while a session opens or is made is decided again as it goes on (S1): a device
//! narrowed out of the session's folder or harness meanwhile is refused what it asked, sent
//! nothing of the session and asked none of its questions, and the others' requests go on. It is
//! decided on the device's grant, whether or not its connection is still there: leaving takes
//! nothing back (D6), and lets nothing through.

use localixd_contracts::access::{Capability, Decision, DeviceGrant};
use localixd_contracts::frame::ReqId;
use localixd_contracts::ids::DeviceId;
use localixd_core::{ConnId, Input};
use serde_json::{Value, json};

use crate::narrowed::{asks_permission, questions};
use crate::rig::{Asked, CWD, Got, Rig};
use crate::updates::said;

/// A phone with the owner's decisions, in `folder` alone when one is given.
fn phone(folder: Option<&str>) -> DeviceGrant {
    DeviceGrant {
        device: DeviceId::try_from("web-3fa2c9d1".to_owned()).unwrap(),
        folders: folder.map(|folder| vec![folder.to_owned()]),
        ..DeviceGrant::owner()
    }
}

/// The phone may work in `/elsewhere` alone from now; the owner's device stays as it was.
fn narrow(rig: &mut Rig) {
    let grants = vec![DeviceGrant::owner(), phone(Some("/elsewhere"))];
    rig.feed(Input::Grants(grants));
}

fn resume(rig: &mut Rig, conn: ConnId, id: &str, from: &Value) -> ReqId {
    let mut params = json!({ "sessionId": id, "cwd": CWD, "mcpServers": [] });
    params["replayFrom"] = from.clone();
    rig.request(conn, "session/resume", params)
}

/// A session of a daemon that was started again since: not open in its harness, `t-1` there.
fn cold() -> (Rig, String) {
    let mut rig = Rig::new();
    let me = rig.client();
    let id = rig.new_session(me, "t-1");
    let mut rig = rig.restarted();
    rig.records.get_mut(&id).unwrap().kept = true;
    (rig, id)
}

/// The harness gives the session's history for the opening `asked`, and answers it.
fn replays(rig: &mut Rig, asked: &Asked) {
    rig.update("t-1", &said("m1", "the history"));
    rig.update("t-1", &json!({ "sessionUpdate": "replay_complete" }));
    rig.answer(asked, json!({ "configOptions": [] }));
}

/// What a client was sent of the session: its updates and its questions.
fn sent_of_it(got: &[Got]) -> usize {
    let asks = got.iter().filter(|got| matches!(got, Got::Ask(..)));
    asks.count() + Rig::updates(got).len()
}

#[test]
fn a_new_session_is_refused_to_a_device_narrowed_out_of_its_folder_as_it_was_made() {
    let mut rig = Rig::new();
    let conn = rig.client_with(phone(None));
    let params = json!({ "cwd": CWD, "mcpServers": [] });
    let req = rig.request(conn, "session/new", params);
    let asked = rig.take("session/new");
    narrow(&mut rig);
    rig.drain(conn);
    rig.answer(&asked, json!({ "sessionId": "t-1", "configOptions": [] }));
    asks_permission(&mut rig, "t-1", 7);
    let got = rig.drain(conn);
    assert_eq!(sent_of_it(&got), 0, "{got:?}");
    assert_eq!(Rig::answer_to(&got, req), Err(-32003));
    // Let go as a session whose client left while it was made.
    assert_eq!(rig.take("session/close").params["sessionId"], "t-1");
}

#[test]
fn an_opening_is_refused_to_a_device_narrowed_out_meanwhile_and_goes_on_for_the_next() {
    for from in [
        json!({ "type": "start" }),
        json!({ "type": "_ai.localix/page", "turns": 5 }),
    ] {
        let (mut rig, id) = cold();
        let them = rig.client_with(phone(None));
        let me = rig.client();
        let refused = resume(&mut rig, them, &id, &from);
        let next = resume(&mut rig, me, &id, &json!({ "type": "start" }));
        let asked = rig.take("session/resume");
        narrow(&mut rig);
        rig.drain(them);
        replays(&mut rig, &asked);
        asks_permission(&mut rig, "t-1", 7);
        let got = rig.drain(them);
        assert_eq!(sent_of_it(&got), 0, "{from}: {got:?}");
        assert_eq!(Rig::answer_to(&got, refused), Err(-32003), "{from}");
        // The one behind it is opened in its turn, as after any opening.
        let asked = rig.take("session/resume");
        replays(&mut rig, &asked);
        let got = rig.drain(me);
        assert!(Rig::answer_to(&got, next).is_ok(), "{from}: {got:?}");
        assert!(
            sent_of_it(&got) >= 2,
            "its history and the question: {got:?}"
        );
    }
}

#[test]
fn a_prompt_waiting_for_an_opening_is_not_put_for_a_device_narrowed_out_or_that_may_not_prompt() {
    let mut viewer = phone(None);
    viewer.decisions = viewer
        .decisions
        .with(Capability::SessionsPrompt, Decision::Deny);
    for grant in [phone(Some("/elsewhere")), viewer] {
        let (mut rig, id) = cold();
        let them = rig.client_with(phone(None));
        let prompt = json!({ "sessionId": id, "prompt": [{ "type": "text", "text": "hi" }] });
        let req = rig.request(them, "session/prompt", prompt);
        let asked = rig.take("session/resume");
        rig.feed(Input::Grants(vec![grant]));
        rig.answer(&asked, json!({ "configOptions": [] }));
        let got = rig.drain(them);
        assert_eq!(Rig::answer_to(&got, req), Err(-32003));
        assert!(!rig.was_asked("session/prompt"));
    }
}

/// The phone's prompt waits for the session's opening, which the harness was asked for.
fn prompted() -> (Rig, ConnId, Asked) {
    let (mut rig, id) = cold();
    let them = rig.client_with(phone(None));
    let prompt = json!({ "sessionId": id, "prompt": [{ "type": "text", "text": "hi" }] });
    rig.request(them, "session/prompt", prompt);
    let asked = rig.take("session/resume");
    (rig, them, asked)
}

/// The phone is let in no more; the owner's device stays as it was.
fn revoke(rig: &mut Rig) {
    rig.feed(Input::Grants(vec![DeviceGrant::owner()]));
}

#[test]
fn a_prompt_waiting_for_an_opening_is_not_put_for_a_device_that_lost_it_and_its_connection() {
    type Happens = fn(&mut Rig, ConnId);
    let cases: [(&str, Happens); 4] = [
        ("revoked", |rig, _| revoke(rig)),
        ("narrowed out, then left", |rig, them| {
            narrow(rig);
            rig.close(them);
        }),
        ("left, then narrowed out", |rig, them| {
            rig.close(them);
            narrow(rig);
        }),
        ("left, then revoked", |rig, them| {
            rig.close(them);
            revoke(rig);
        }),
    ];
    for (case, happens) in cases {
        let (mut rig, them, asked) = prompted();
        happens(&mut rig, them);
        rig.answer(&asked, json!({ "configOptions": [] }));
        assert!(!rig.was_asked("session/prompt"), "{case}");
    }
}

/// D6: a client that leaves takes back nothing it asked, though the grants are read again.
#[test]
fn a_prompt_waiting_for_an_opening_is_put_for_a_client_that_left_with_its_grant_as_it_was() {
    let (mut rig, them, asked) = prompted();
    rig.close(them);
    rig.feed(Input::Grants(vec![DeviceGrant::owner(), phone(None)]));
    rig.answer(&asked, json!({ "configOptions": [] }));
    assert!(rig.was_asked("session/prompt"));
}

#[test]
fn a_prompt_waiting_for_its_session_s_record_opens_nothing_for_a_device_revoked_meanwhile() {
    let (mut rig, id) = cold();
    let prompt = json!({ "sessionId": id, "prompt": [{ "type": "text", "text": "hi" }] });
    // Refused at the gate, which knows the session's place from now and reads the store no more.
    let other = rig.client_with(DeviceGrant {
        device: DeviceId::try_from("web-00000001".to_owned()).unwrap(),
        ..phone(Some("/elsewhere"))
    });
    rig.request(other, "session/prompt", prompt.clone());
    let them = rig.client_with(phone(None));
    rig.store_held = Some(Vec::new());
    rig.request(them, "session/prompt", prompt);
    assert_eq!(rig.store_held.as_ref().map(Vec::len), Some(1));
    revoke(&mut rig);
    rig.release_store();
    assert!(!rig.was_asked("session/resume"));
}

/// Choosing another harness's model starts a session there, which its device may do no more.
#[test]
fn a_waiting_move_to_another_harness_is_refused_to_a_device_narrowed_out_of_that_harness() {
    for narrowed in [true, false] {
        let mut rig = Rig::with_harnesses(&["alpha", "beta"]);
        let me = rig.client();
        let id = rig.new_session(me, "t-1");
        let mut rig = rig.restarted();
        let them = rig.client_with(phone(None));
        resume(&mut rig, them, &id, &Value::Null);
        let asked = rig.take("session/resume");
        let pick = json!({ "sessionId": id, "configId": "model", "type": "id", "value": "beta" });
        let req = rig.request(them, "session/set_config_option", pick);
        let harnesses = narrowed.then(|| vec!["alpha".to_owned().try_into().unwrap()]);
        rig.feed(Input::Grants(vec![DeviceGrant {
            harnesses,
            ..phone(None)
        }]));
        rig.answer(&asked, json!({ "configOptions": [] }));
        assert_eq!(rig.was_asked("session/new"), !narrowed);
        if narrowed {
            assert_eq!(Rig::answer_to(&rig.drain(them), req), Err(-32003));
        }
    }
}

/// Opening with MCP servers needs what starting a session with them does (S1).
#[test]
fn a_waiting_opening_with_servers_is_refused_to_a_device_that_may_give_none_any_more() {
    let program =
        json!({ "type": "stdio", "name": "s", "command": "/bin/x", "args": [], "env": [] });
    for lost in [Capability::SessionsStart, Capability::McpLocal] {
        for (servers, may) in [(json!([program]), false), (json!([]), true)] {
            let (mut rig, id) = cold();
            let me = rig.client();
            resume(&mut rig, me, &id, &Value::Null);
            let asked = rig.take("session/resume");
            let them = rig.client_with(phone(None));
            let params = json!({ "sessionId": id, "cwd": CWD, "mcpServers": servers });
            let req = rig.request(them, "session/resume", params);
            let mut less = phone(None);
            less.decisions = less.decisions.with(lost, Decision::Deny);
            rig.feed(Input::Grants(vec![DeviceGrant::owner(), less]));
            rig.answer(&asked, json!({ "configOptions": [] }));
            let answer = Rig::answer_to(&rig.drain(them), req);
            assert_eq!(answer.is_ok(), may, "{lost:?} {servers}: {answer:?}");
        }
    }
}

#[test]
fn a_device_narrowed_but_not_out_of_the_session_opens_it() {
    let (mut rig, id) = cold();
    let them = rig.client_with(phone(None));
    let req = resume(&mut rig, them, &id, &json!({ "type": "start" }));
    let asked = rig.take("session/resume");
    rig.feed(Input::Grants(vec![phone(Some(CWD))]));
    replays(&mut rig, &asked);
    asks_permission(&mut rig, "t-1", 7);
    let got = rig.drain(them);
    assert!(Rig::answer_to(&got, req).is_ok());
    assert!(sent_of_it(&got) >= 2, "{got:?}");
}

/// A session moved to a harness outside a watcher's: its questions there are not the watcher's.
#[test]
fn a_question_is_never_put_to_a_watcher_whose_harnesses_do_not_reach_the_session() {
    let mut rig = Rig::with_harnesses(&["alpha", "beta"]);
    let me = rig.client();
    let id = rig.new_session(me, "a-1");
    let them = rig.client_with(DeviceGrant {
        harnesses: Some(vec!["alpha".to_owned().try_into().unwrap()]),
        ..phone(None)
    });
    let opened = resume(&mut rig, them, &id, &Value::Null);
    assert!(Rig::answer_to(&rig.drain(them), opened).is_ok());
    let pick = json!({ "sessionId": id, "configId": "model", "type": "id", "value": "beta" });
    rig.request(me, "session/set_config_option", pick);
    let asked = rig.take("session/new");
    assert_eq!(rig.spawned[&asked.conn], "beta");
    rig.harness = Some(asked.conn);
    rig.answer(&asked, json!({ "sessionId": "b-1", "configOptions": [] }));
    asks_permission(&mut rig, "b-1", 7);
    assert_eq!(questions(&mut rig, me).0.len(), 1, "the owner's to answer");
    assert_eq!(questions(&mut rig, them).0, vec![]);
}
