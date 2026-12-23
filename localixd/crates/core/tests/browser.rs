//! The machine's browser (`_ai.localix/browser/serve`, `_ai.localix/browser/call`), as its two
//! clients see it: the extension's connection (device `browser`) says it serves the browser's MCP
//! server, and a program of the person's (device `local`) calls it; each call reaches the serving
//! connection as the `mcp/message` the per-chat bridge sends, and its answer is the call's. The
//! core in process, both clients played by the test.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    reason = "test code: a broken expectation is the test's failure"
)]

#[path = "sessions/rig.rs"]
#[allow(
    dead_code,
    reason = "shared by several test targets, each using part of it"
)]
mod rig;
#[path = "sessions/seen.rs"]
#[allow(
    dead_code,
    reason = "shared by several test targets, each using part of it"
)]
mod seen;

use localixd_contracts::access::DeviceGrant;
use localixd_contracts::acp::Error;
use localixd_contracts::frame::{AskId, Inbound, ReqId};
use localixd_contracts::ids::DeviceId;
use localixd_core::bridge::MCP_CALL_WITHIN_MS;
use localixd_core::{ConnId, Input};
use rig::{Got, Rig};
use serde_json::{Value, json};

const SERVE: &str = "_ai.localix/browser/serve";
const CALL: &str = "_ai.localix/browser/call";
/// The code a call is answered with when no connection serves the browser.
const NO_BROWSER: i32 = -32012;
const REFUSED: i32 = -32003;

/// The extension's connection: the device `browser`, kept to its chats' folder.
fn extension(rig: &mut Rig) -> ConnId {
    rig.client_with(DeviceGrant::browser("/chats".to_owned()))
}

/// A device of another machine (a phone through the link), with the owner's profile.
fn phone(rig: &mut Rig) -> ConnId {
    let device = DeviceId::try_from("web-3fa2c9d1".to_owned()).unwrap();
    rig.client_with(DeviceGrant {
        device,
        ..DeviceGrant::owner()
    })
}

/// `conn` serves the browser as `server`, answered `{}`.
fn serve(rig: &mut Rig, conn: ConnId, server: &str) {
    let req = rig.request(conn, SERVE, json!({ "serverId": server }));
    let got = rig.drain(conn);
    assert_eq!(Rig::answer_to(&got, req), Ok(json!({})), "{got:?}");
}

/// The answer `conn` was sent to `req`, and every other thing it was sent.
fn answered(rig: &mut Rig, conn: ConnId, req: ReqId) -> Result<Value, i32> {
    Rig::answer_to(&rig.drain(conn), req)
}

/// The one `mcp/message` `conn` was asked.
fn asked_mcp(rig: &mut Rig, conn: ConnId) -> (AskId, Value) {
    let asks: Vec<(AskId, Value)> = rig
        .drain(conn)
        .into_iter()
        .filter_map(|got| match got {
            Got::Ask(ask, "mcp/message", params) => Some((ask, params)),
            Got::Answer(..) | Got::Note(..) | Got::Ask(..) | Got::Withdraw(_) => None,
        })
        .collect();
    let [one] = &asks[..] else {
        panic!("one mcp/message: {asks:?}")
    };
    one.clone()
}

/// `conn` answers the question `ask` with an ACP error.
fn fail_ask(rig: &mut Rig, conn: ConnId, ask: AskId, error: Error) {
    let inbound = Inbound::Answer {
        ask,
        result: Err(error),
    };
    rig.feed(Input::from_client(conn, inbound));
}

#[test]
fn a_call_reaches_the_serving_connection_and_its_answer_is_the_callers() {
    let mut rig = Rig::new();
    let chrome = extension(&mut rig);
    let app = rig.client();
    serve(&mut rig, chrome, "srv-b");
    let params = json!({ "name": "tabs", "arguments": {} });
    let req = rig.request(
        app,
        CALL,
        json!({ "method": "tools/call", "params": params }),
    );
    let (ask, asked) = asked_mcp(&mut rig, chrome);
    assert_eq!(asked["serverId"], "srv-b");
    assert_eq!(asked["method"], "tools/call");
    assert_eq!(asked["params"], params);
    assert!(asked["requestId"].is_string(), "{asked}");
    assert!(asked.get("sessionId").is_none(), "no chat: {asked}");
    assert_eq!(answered(&mut rig, app, req), Err(rig::NO_ANSWER), "waits");
    let result = json!({ "content": [{ "type": "text", "text": "2 tabs" }] });
    rig.answer_ask(chrome, ask, json!({ "result": result }));
    assert_eq!(answered(&mut rig, app, req), Ok(result));
    // A call with no params is sent none, and a fresh request id.
    let req = rig.request(app, CALL, json!({ "method": "tools/list" }));
    let (ask, again) = asked_mcp(&mut rig, chrome);
    assert!(again.get("params").is_none_or(Value::is_null), "{again}");
    assert_ne!(again["requestId"], asked["requestId"]);
    rig.answer_ask(chrome, ask, json!({ "result": { "tools": [] } }));
    assert_eq!(answered(&mut rig, app, req), Ok(json!({ "tools": [] })));
}

#[test]
fn an_mcp_error_or_an_acp_error_from_the_browser_is_the_callers_error() {
    let mut rig = Rig::new();
    let chrome = extension(&mut rig);
    let app = rig.client();
    serve(&mut rig, chrome, "srv-b");
    let req = rig.request(app, CALL, json!({ "method": "tools/call", "params": {} }));
    let (ask, _) = asked_mcp(&mut rig, chrome);
    let error = json!({ "code": -32601, "message": "no such tool" });
    rig.answer_ask(chrome, ask, json!({ "error": error }));
    assert_eq!(answered(&mut rig, app, req), Err(-32601));
    assert_eq!(rig.said.get(&req).map(String::as_str), Some("no such tool"));
    let req = rig.request(app, CALL, json!({ "method": "tools/call", "params": {} }));
    let (ask, _) = asked_mcp(&mut rig, chrome);
    fail_ask(&mut rig, chrome, ask, Error::new(-32602, "bad tab"));
    assert_eq!(answered(&mut rig, app, req), Err(-32602));
    assert_eq!(rig.said.get(&req).map(String::as_str), Some("bad tab"));
}

#[test]
fn with_no_browser_served_a_call_fails_saying_so() {
    let mut rig = Rig::new();
    let app = rig.client();
    let req = rig.request(app, CALL, json!({ "method": "tools/list" }));
    assert_eq!(answered(&mut rig, app, req), Err(NO_BROWSER));
    assert_eq!(rig.refusals[&req], json!({ "reason": "no_browser" }));
    let said = rig.said[&req].clone();
    assert!(said.starts_with("no browser is connected"), "{said}");
}

#[test]
fn the_last_to_serve_takes_over_and_the_one_before_serves_again_once_it_leaves() {
    let mut rig = Rig::new();
    let (first, second) = (extension(&mut rig), extension(&mut rig));
    let app = rig.client();
    serve(&mut rig, first, "srv-1");
    serve(&mut rig, second, "srv-2");
    let req = rig.request(app, CALL, json!({ "method": "tools/list" }));
    assert_eq!(asked_mcp(&mut rig, second).1["serverId"], "srv-2");
    assert!(
        rig.drain(first)
            .iter()
            .all(|got| !matches!(got, Got::Ask(..)))
    );
    // The server leaves while asked: the call fails as for no browser.
    rig.close(second);
    assert_eq!(answered(&mut rig, app, req), Err(NO_BROWSER));
    // The first, still connected, serves again: a second Chrome closed leaves the first one's.
    rig.request(app, CALL, json!({ "method": "tools/list" }));
    assert_eq!(asked_mcp(&mut rig, first).1["serverId"], "srv-1");
    // Serving again under a new id moves it, and a close forgets only its own.
    serve(&mut rig, first, "srv-3");
    let other = extension(&mut rig);
    rig.close(other);
    rig.request(app, CALL, json!({ "method": "ping" }));
    assert_eq!(asked_mcp(&mut rig, first).1["serverId"], "srv-3");
    // With every server gone, nobody serves.
    rig.close(first);
    let req = rig.request(app, CALL, json!({ "method": "ping" }));
    assert_eq!(answered(&mut rig, app, req), Err(NO_BROWSER));
}

#[test]
fn only_the_browser_device_serves_and_only_local_calls() {
    let mut rig = Rig::new();
    let app = rig.client();
    let chrome = extension(&mut rig);
    let away = phone(&mut rig);
    for conn in [app, away] {
        let req = rig.request(conn, SERVE, json!({ "serverId": "srv-x" }));
        assert_eq!(answered(&mut rig, conn, req), Err(REFUSED));
        assert_eq!(rig.refusals[&req]["reason"], "not-granted");
    }
    serve(&mut rig, chrome, "srv-b");
    for conn in [chrome, away] {
        let req = rig.request(conn, CALL, json!({ "method": "tools/list" }));
        assert_eq!(answered(&mut rig, conn, req), Err(REFUSED));
        assert_eq!(rig.refusals[&req]["reason"], "not-granted");
    }
    assert!(
        rig.drain(chrome)
            .iter()
            .all(|got| !matches!(got, Got::Ask(..)))
    );
}

#[test]
fn a_browser_that_does_not_answer_in_time_is_withdrawn_from_and_the_call_fails() {
    let mut rig = Rig::new();
    let chrome = extension(&mut rig);
    let app = rig.client();
    serve(&mut rig, chrome, "srv-b");
    let req = rig.request(app, CALL, json!({ "method": "tools/call", "params": {} }));
    let (ask, _) = asked_mcp(&mut rig, chrome);
    let due = rig
        .core
        .next_due()
        .map(localixd_contracts::time::Now::as_millis);
    assert_eq!(due, Some(rig.now + MCP_CALL_WITHIN_MS));
    rig.now += MCP_CALL_WITHIN_MS;
    rig.feed(Input::Due);
    assert_eq!(answered(&mut rig, app, req), Err(-32603));
    assert!(rig.drain(chrome).contains(&Got::Withdraw(ask)));
    // A late answer changes nothing.
    rig.answer_ask(chrome, ask, json!({ "result": {} }));
    assert_eq!(
        rig.drain(app),
        Vec::<Got>::new(),
        "a late answer is nobody's"
    );
}

#[test]
fn a_caller_that_leaves_withdraws_its_call_from_the_browser() {
    let mut rig = Rig::new();
    let chrome = extension(&mut rig);
    let app = rig.client();
    serve(&mut rig, chrome, "srv-b");
    rig.request(app, CALL, json!({ "method": "tools/call", "params": {} }));
    let (ask, _) = asked_mcp(&mut rig, chrome);
    rig.close(app);
    assert!(rig.drain(chrome).contains(&Got::Withdraw(ask)));
    assert_eq!(rig.core.next_due(), None, "no deadline is left armed");
}

#[test]
fn initialize_says_the_daemon_offers_the_browser() {
    let mut rig = Rig::new();
    let app = rig.client();
    let req = rig.request(
        app,
        "initialize",
        json!({ "protocolVersion": 2, "capabilities": {}, "info": { "name": "t", "version": "0" } }),
    );
    let answer = answered(&mut rig, app, req).unwrap();
    assert_eq!(answer["_meta"]["ai.localix/daemon"]["browser"], true);
}

#[test]
fn each_call_names_its_caller_so_the_browser_keeps_callers_apart() {
    let mut rig = Rig::new();
    let chrome = extension(&mut rig);
    let (first, second) = (rig.client(), rig.client());
    serve(&mut rig, chrome, "srv-b");
    let caller = |rig: &mut Rig, conn: ConnId| {
        rig.request(conn, CALL, json!({ "method": "tools/list" }));
        let (ask, asked) = asked_mcp(rig, chrome);
        rig.answer_ask(chrome, ask, json!({ "result": { "tools": [] } }));
        asked["_meta"]["ai.localix/caller"].clone()
    };
    let one = caller(&mut rig, first);
    assert!(one.is_u64(), "a number: {one}");
    assert_eq!(
        caller(&mut rig, first),
        one,
        "the same for each of its calls"
    );
    assert_ne!(
        caller(&mut rig, second),
        one,
        "another for another connection"
    );
}
