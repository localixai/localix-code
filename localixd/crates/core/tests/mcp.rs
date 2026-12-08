//! A client's own MCP servers (`acp`) through the bridge, as a harness and a client see it: the
//! harness is given the bridge's `http` server, what it posts there reaches the client that last
//! declared the server as `mcp/message`, and the client's answer is the response; a server no
//! client serves is answered by the bridge, and a client that does not answer in time is withdrawn
//! from. The core in process, the harness and the bridge's poster played by the test.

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

use localixd_contracts::frame::AskId;
use localixd_core::sessions::MCP_CALL_WITHIN_MS;
use localixd_core::{ConnId, Input, McpCall, McpCallId, McpReply};
use rig::{CWD, Got, Rig};
use serde_json::{Value, json};

const BASE: &str = "http://127.0.0.1:4100/mcp/secret";

fn browser(id: &str) -> Value {
    json!([{ "type": "acp", "name": "browser", "serverId": id }])
}

/// A session `theirs` made by `me` with the client's `browser` server: its id, and the address
/// the harness was given for it.
fn made(rig: &mut Rig, me: ConnId, theirs: &str) -> (String, String) {
    let req = rig.request(
        me,
        "session/new",
        json!({ "cwd": CWD, "mcpServers": browser("srv-1") }),
    );
    let asked = rig.take("session/new");
    let given = asked.params["mcpServers"][0].clone();
    assert_eq!(given["type"], "http");
    assert_eq!(given["name"], "browser");
    assert_eq!(given["headers"], json!([]));
    rig.answer(&asked, json!({ "sessionId": theirs, "configOptions": [] }));
    let got = rig.drain(me);
    let id = Rig::answer_to(&got, req).unwrap()["sessionId"]
        .as_str()
        .unwrap()
        .to_owned();
    (id, given["url"].as_str().unwrap().to_owned())
}

/// Posts `message` to the address `url` as the shell does (the path's chat and server): the
/// bridge's reply, none while the call waits for a client.
fn post(rig: &mut Rig, number: u64, url: &str, message: Value) -> Option<McpReply> {
    let Some((chat, server)) = url
        .strip_prefix(&format!("{BASE}/"))
        .and_then(|rest| rest.split_once('/'))
    else {
        panic!("an address the bridge gives: {url}")
    };
    let id = McpCallId::new(number);
    rig.feed(Input::Mcp(McpCall {
        id,
        chat: chat.to_owned(),
        server: server.to_owned(),
        message,
    }));
    replied(rig, id)
}

fn replied(rig: &Rig, id: McpCallId) -> Option<McpReply> {
    rig.mcp
        .iter()
        .find(|(call, _)| *call == id)
        .map(|(_, reply)| reply.clone())
}

/// The one `mcp/message` `conn` was asked.
fn asked_mcp(rig: &mut Rig, conn: ConnId) -> (AskId, Value) {
    let got = rig.drain(conn);
    let asks: Vec<(AskId, Value)> = got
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

fn request(id: u64, method: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": {} })
}

#[test]
fn initialize_offers_acp_servers_only_with_a_bridge() {
    for (bridged, offered) in [(false, Value::Null), (true, json!({}))] {
        let mut rig = Rig::new();
        if bridged {
            rig = rig.bridged(BASE);
        }
        let me = rig.client();
        let req = rig.request(
            me,
            "initialize",
            json!({ "protocolVersion": 2, "capabilities": {}, "info": { "name": "t", "version": "0" } }),
        );
        let got = rig.drain(me);
        let answer = Rig::answer_to(&got, req).unwrap();
        assert_eq!(answer["capabilities"]["session"]["mcp"]["acp"], offered);
    }
}

#[test]
fn a_harness_call_reaches_the_declaring_client_and_its_answer_is_the_response() {
    let mut rig = Rig::new().bridged(BASE);
    let me = rig.client();
    let (id, url) = made(&mut rig, me, "h-1");
    assert!(url.starts_with(&format!("{BASE}/new-")), "{url}");
    assert!(url.ends_with("/browser"), "{url}");
    let call = McpCallId::new(1);
    rig.feed(Input::Mcp(McpCall {
        id: call,
        chat: url.split('/').nth_back(1).unwrap().to_owned(),
        server: "browser".into(),
        message: request(7, "tools/list"),
    }));
    assert_eq!(replied(&rig, call), None, "waits for the client");
    let (ask, params) = asked_mcp(&mut rig, me);
    assert_eq!(params["serverId"], "srv-1");
    assert_eq!(params["method"], "tools/list");
    assert_eq!(params["params"], json!({}));
    assert!(
        params.get("sessionId").is_none(),
        "the server's id names the chat: {id}"
    );
    assert!(params["requestId"].is_string());
    let tools = json!({ "tools": [{ "name": "window", "inputSchema": { "type": "object" } }] });
    rig.answer_ask(me, ask, json!({ "result": tools }));
    assert_eq!(
        replied(&rig, call),
        Some(McpReply::Answer(
            json!({ "jsonrpc": "2.0", "id": 7, "result": tools })
        ))
    );
    // An error the client answers is the harness's error.
    let error = json!({ "code": -32601, "message": "no such tool" });
    let _ = post(&mut rig, 2, &url, request(8, "tools/call"));
    let (ask, _) = asked_mcp(&mut rig, me);
    rig.answer_ask(me, ask, json!({ "error": error }));
    assert_eq!(
        replied(&rig, McpCallId::new(2)),
        Some(McpReply::Answer(
            json!({ "jsonrpc": "2.0", "id": 8, "error": error })
        ))
    );
}

#[test]
fn the_latest_declarer_is_asked_and_a_closed_one_is_stood_in_for() {
    let mut rig = Rig::new().bridged(BASE);
    let first = rig.client();
    let (id, url) = made(&mut rig, first, "h-1");
    let _ = post(&mut rig, 1, &url, request(1, "tools/list"));
    let (ask, _) = asked_mcp(&mut rig, first);
    let tools = json!({ "tools": [] });
    rig.answer_ask(first, ask, json!({ "result": tools }));
    // Another client opens the chat and declares the server under its own id: it is asked now.
    let second = rig.client();
    let resume = json!({ "sessionId": id, "cwd": CWD, "mcpServers": browser("srv-2") });
    rig.request(second, "session/resume", resume);
    let _ = post(&mut rig, 2, &url, request(2, "ping"));
    let (_, params) = asked_mcp(&mut rig, second);
    assert_eq!(params["serverId"], "srv-2");
    assert!(
        rig.drain(first)
            .iter()
            .all(|got| !matches!(got, Got::Ask(..)))
    );
    // The second leaves while asked: the call is answered as for a server nobody serves.
    rig.close(second);
    assert_eq!(
        replied(&rig, McpCallId::new(2)),
        Some(McpReply::Answer(
            json!({ "jsonrpc": "2.0", "id": 2, "result": {} })
        ))
    );
    // The first did not declare again after the second: nobody serves it now.
    let closed = |rig: &mut Rig, number: u64, method: &str| match post(
        rig,
        number,
        &url,
        request(number, method),
    ) {
        Some(McpReply::Answer(response)) => response,
        other => panic!("{other:?}"),
    };
    let call = closed(&mut rig, 3, "tools/call");
    assert_eq!(call["result"]["isError"], true);
    assert_eq!(call["result"]["content"][0]["type"], "text");
    assert!(
        call["result"]["content"][0]["text"]
            .as_str()
            .unwrap()
            .contains("closed")
    );
    assert_eq!(
        closed(&mut rig, 4, "tools/list")["result"],
        tools,
        "the last list"
    );
    assert!(
        closed(&mut rig, 5, "initialize")["error"].is_object(),
        "none kept"
    );
    assert_eq!(closed(&mut rig, 6, "ping")["result"], json!({}));
    assert!(closed(&mut rig, 7, "resources/list")["error"].is_object());
    // The first declares it again: it is asked once more.
    let resume = json!({ "sessionId": id, "cwd": CWD, "mcpServers": browser("srv-3") });
    rig.request(first, "session/resume", resume);
    let _ = post(&mut rig, 8, &url, request(8, "tools/call"));
    assert_eq!(asked_mcp(&mut rig, first).1["serverId"], "srv-3");
}

#[test]
fn a_client_that_does_not_answer_in_time_is_withdrawn_from_and_the_call_fails() {
    let mut rig = Rig::new().bridged(BASE);
    let me = rig.client();
    let (_, url) = made(&mut rig, me, "h-1");
    let _ = post(&mut rig, 1, &url, request(1, "tools/call"));
    let (ask, _) = asked_mcp(&mut rig, me);
    assert_eq!(
        rig.core
            .next_due()
            .map(localixd_contracts::time::Now::as_millis),
        Some(rig.now + MCP_CALL_WITHIN_MS)
    );
    rig.now += MCP_CALL_WITHIN_MS;
    rig.feed(Input::Due);
    let Some(McpReply::Answer(response)) = replied(&rig, McpCallId::new(1)) else {
        panic!("answered at its deadline")
    };
    assert_eq!(response["id"], 1);
    assert_eq!(response["error"]["code"], -32603);
    assert!(rig.drain(me).contains(&Got::Withdraw(ask)));
    // A late answer changes nothing.
    rig.answer_ask(me, ask, json!({ "result": {} }));
    assert_eq!(rig.mcp.len(), 1);
}

#[test]
fn what_is_not_a_given_address_or_a_request_is_answered_by_the_bridge() {
    let mut rig = Rig::new().bridged(BASE);
    let me = rig.client();
    let (id, url) = made(&mut rig, me, "h-1");
    let other = format!("{BASE}/{id}/browser");
    assert_eq!(
        post(&mut rig, 1, &other, request(1, "ping")),
        Some(McpReply::Unknown),
        "never given"
    );
    let elsewhere = url.replace("/browser", "/files");
    assert_eq!(
        post(&mut rig, 2, &elsewhere, request(2, "ping")),
        Some(McpReply::Unknown)
    );
    let note = json!({ "jsonrpc": "2.0", "method": "notifications/initialized" });
    assert_eq!(post(&mut rig, 3, &url, note), Some(McpReply::Accepted));
    let response = json!({ "jsonrpc": "2.0", "id": 1, "result": {} });
    assert_eq!(post(&mut rig, 4, &url, response), Some(McpReply::Accepted));
    assert!(matches!(
        post(&mut rig, 5, &url, json!([request(1, "ping")])),
        Some(McpReply::Invalid(_))
    ));
    let Some(McpReply::Answer(refused)) = post(
        &mut rig,
        6,
        &url,
        json!({ "jsonrpc": "2.0", "id": 9, "method": "tools/call", "params": [1] }),
    ) else {
        panic!("answered")
    };
    assert_eq!(refused["error"]["code"], -32602);
    assert!(
        rig.drain(me).iter().all(|got| !matches!(got, Got::Ask(..))),
        "nothing asked"
    );
}

#[test]
fn without_a_bridge_a_clients_acp_servers_are_left_out_for_the_harness() {
    let mut rig = Rig::new();
    let me = rig.client();
    let mixed = json!([
        { "type": "http", "name": "x", "url": "https://mcp.example.com/", "headers": [] },
        { "type": "acp", "name": "browser", "serverId": "srv-1" },
    ]);
    rig.request(
        me,
        "session/new",
        json!({ "cwd": CWD, "mcpServers": mixed }),
    );
    let asked = rig.take("session/new");
    let given = asked.params["mcpServers"].as_array().unwrap();
    assert_eq!(given.len(), 1, "{given:?}");
    assert_eq!(given[0]["name"], "x");
}
