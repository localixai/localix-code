//! Another device and an application's own dialog (S1): whatever way it names one, by a call the
//! gate decides or by one its family does, there is none; and no task holds one's id, which every
//! device would be told.

use localixd_contracts::access::DeviceGrant;
use localixd_contracts::frame::Inbound;
use localixd_contracts::protocol::{AGENT_ACCESS_V2, EXTENSION_ACCESS, MethodAccess, Target};
use localixd_core::computer::ComputerCall;
use localixd_core::{ConnId, Input};
use serde_json::{Value, json};

use crate::rig::{CWD, Rig};
use crate::screen;
use crate::updates::state;
use crate::{phone, talked};

/// A call refused, with the reason it was given.
fn refused(rig: &mut Rig, conn: ConnId, method: &str, params: Value) -> (i32, Value) {
    let req = rig.request(conn, method, params);
    let code = Rig::answer_to(&rig.drain(conn), req).unwrap_err();
    (code, rig.refusals[&req].clone())
}

#[test]
fn a_cancel_of_another_device_stops_nothing() {
    let mut rig = Rig::new();
    let app = rig.client_with(DeviceGrant::local());
    let id = talked(&mut rig, app, "h-1");
    let away = rig.client_with(phone());
    rig.update("h-1", &state("running"));
    let cancel = |conn| {
        let method = "session/cancel".to_owned();
        let params = json!({ "sessionId": id });
        Input::from_client(conn, Inbound::Notification { method, params })
    };
    rig.feed(cancel(away));
    let stopped = ("session/cancel", json!({ "sessionId": "h-1" }));
    assert!(!rig.notified.contains(&stopped));
    rig.feed(cancel(app));
    assert!(rig.notified.contains(&stopped), "this machine's own does");
}

#[test]
fn every_call_that_names_a_session_is_told_there_is_none() {
    let mut rig = Rig::new();
    let app = rig.client_with(DeviceGrant::local());
    let id = talked(&mut rig, app, "h-1");
    let away = rig.client_with(phone());
    let of = |more: Value| {
        let mut params = json!({ "sessionId": id });
        for (key, value) in more.as_object().unwrap() {
            params[key] = value.clone();
        }
        params
    };
    let prompt = json!([{ "type": "text", "text": "hi" }]);
    let calls = [
        (
            "session/resume",
            of(json!({ "cwd": CWD, "mcpServers": [] })),
        ),
        ("session/prompt", of(json!({ "prompt": prompt }))),
        ("session/close", of(json!({}))),
        ("session/delete", of(json!({}))),
        (
            "session/set_config_option",
            of(json!({ "configId": "mode", "type": "id", "value": "ask" })),
        ),
        ("session/options", of(json!({ "cwd": CWD }))),
        ("tool_call/cancel", of(json!({ "toolCallId": "t" }))),
        ("terminal/cancel", of(json!({ "terminalId": "t" }))),
        ("_ai.localix/session/rename", of(json!({ "title": "Mine" }))),
        (
            "_ai.localix/session/history",
            of(json!({ "before": "Kq3vX9mT2bLw.1.0", "turns": 5 })),
        ),
        ("_ai.localix/session/step", of(json!({ "toolCallId": "t" }))),
        (
            "_ai.localix/queue/put",
            of(json!({ "key": "k", "prompt": prompt })),
        ),
        ("_ai.localix/queue/get", of(json!({ "key": "k" }))),
        ("_ai.localix/queue/remove", of(json!({ "key": "k" }))),
        ("_ai.localix/queue/now", of(json!({ "key": "k" }))),
        ("_ai.localix/queue/resume", of(json!({}))),
    ];
    for (method, params) in &calls {
        let (code, _) = refused(&mut rig, away, method, params.clone());
        assert_eq!(code, -32002, "{method}");
    }
    // Every other method on one session is none the daemon has yet, or a notification.
    for (method, access) in AGENT_ACCESS_V2
        .iter()
        .chain(EXTENSION_ACCESS.concat().iter())
    {
        let named = matches!(
            access,
            MethodAccess::Needs(_, Target::Session | Target::Open | Target::Option)
        );
        if named && *method != "session/cancel" && !calls.iter().any(|(tried, _)| tried == method) {
            let (code, _) = refused(&mut rig, away, method, of(json!({})));
            assert_eq!(
                code, -32601,
                "{method} names a session and is not tried here"
            );
        }
    }
    assert!(rig.asked.is_empty(), "{:?}", rig.asked);
}

#[test]
fn a_task_holds_none_whoever_gives_it() {
    let mut rig = Rig::new();
    let app = rig.client_with(DeviceGrant::local());
    let id = talked(&mut rig, app, "h-1");
    let away = rig.client_with(phone());
    for (number, conn) in [app, away].into_iter().enumerate() {
        let operation = |what: &str| format!("{what}-{number}");
        let new = json!({ "operationId": operation("with"), "root": CWD, "title": "A task" });
        let with = |mut params: Value| {
            params["sessionId"] = json!(id);
            params
        };
        let none = (-32602, json!({ "reason": "no such chat" }));
        let create = "_ai.localix/work/create";
        assert_eq!(refused(&mut rig, conn, create, with(new.clone())), none);
        let req = rig.request(conn, create, new);
        let made = Rig::answer_to(&rig.drain(conn), req).unwrap();
        let update = with(json!({
            "operationId": operation("given"), "workId": made["work"]["workId"], "revision": 1,
        }));
        let given = refused(&mut rig, conn, "_ai.localix/work/update", update);
        assert_eq!(given, none);
    }
}

/// As a session nobody has: its turn runs, and the device may use the computer.
#[test]
fn a_permit_is_begun_in_none() {
    let mut rig = screen::machine(screen::hello());
    let app = rig.client_with(DeviceGrant::local());
    let id = talked(&mut rig, app, "h-1");
    rig.update("h-1", &state("running"));
    let away = rig.client_with(phone());
    let begin = "_ai.localix/computer/begin";
    let mut asked = |id: &str| screen::call(&mut rig, away, begin, screen::begin(id, "t", false));
    let nobodys = asked("s-nobody");
    assert_eq!(asked(&id), nobodys);
    assert!(nobodys.is_err());
    let asks = |call: &ComputerCall| matches!(call, ComputerCall::Begin { .. });
    assert!(!rig.computer.iter().any(asks));
}
