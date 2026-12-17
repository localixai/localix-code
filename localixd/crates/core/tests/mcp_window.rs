//! Local desktop preference and fallback routing for the `window` MCP server across local and
//! remote clients.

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
use localixd_contracts::frame::AskId;
use localixd_contracts::ids::DeviceId;
use localixd_core::{ConnId, Input, McpCall, McpCallId, McpReply};
use rig::{CWD, Got, Rig};
use serde_json::{Value, json};

const BASE: &str = "http://127.0.0.1:4100/mcp/secret";

fn window(id: &str) -> Value {
    json!([{ "type": "acp", "name": "window", "serverId": id }])
}

/// A remote web/phone device with the owner's profile (`device.is_here() == false`).
fn remote_client(rig: &mut Rig) -> ConnId {
    let device = DeviceId::try_from("web-3fa2c9d1".to_owned()).unwrap();
    rig.client_with(DeviceGrant {
        device,
        ..DeviceGrant::owner()
    })
}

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
    rig.mcp
        .iter()
        .find(|(call, _)| *call == id)
        .map(|(_, reply)| reply.clone())
}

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
fn local_window_host_is_preferred_over_remote_clients_and_serves_remote_sessions() {
    let mut rig = Rig::new().bridged(BASE);
    let desktop = rig.client();
    let phone = remote_client(&mut rig);

    // Local desktop creates a session with its window server.
    let req = rig.request(
        desktop,
        "session/new",
        json!({ "cwd": CWD, "mcpServers": window("window/draft-1") }),
    );
    let asked = rig.take("session/new");
    let desktop_url = asked.params["mcpServers"][0]["url"]
        .as_str()
        .unwrap()
        .to_owned();
    rig.answer(
        &asked,
        json!({ "sessionId": "h-desktop", "configOptions": [] }),
    );
    let desktop_session = Rig::answer_to(&rig.drain(desktop), req).unwrap()["sessionId"]
        .as_str()
        .unwrap()
        .to_owned();

    // Remote phone resumes the same session declaring its own window server: desktop keeps it.
    rig.request(
        phone,
        "session/resume",
        json!({ "sessionId": desktop_session, "cwd": CWD, "mcpServers": window("window/phone-1") }),
    );
    let _ = post(&mut rig, 1, &desktop_url, request(1, "tools/call"));
    let (ask, params) = asked_mcp(&mut rig, desktop);
    assert_eq!(params["serverId"], "window/draft-1");
    rig.answer_ask(desktop, ask, json!({ "result": { "content": [] } }));
    assert!(
        rig.drain(phone)
            .iter()
            .all(|got| !matches!(got, Got::Ask(..)))
    );

    // Remote phone creates a brand-new session: window calls route dynamically to desktop.
    let req = rig.request(
        phone,
        "session/new",
        json!({ "cwd": CWD, "mcpServers": window("window/phone-new") }),
    );
    let asked = rig.take("session/new");
    let remote_url = asked.params["mcpServers"][0]["url"]
        .as_str()
        .unwrap()
        .to_owned();
    rig.answer(
        &asked,
        json!({ "sessionId": "h-remote", "configOptions": [] }),
    );
    let remote_session = Rig::answer_to(&rig.drain(phone), req).unwrap()["sessionId"]
        .as_str()
        .unwrap()
        .to_owned();

    let _ = post(&mut rig, 2, &remote_url, request(2, "tools/call"));
    let (ask, params) = asked_mcp(&mut rig, desktop);
    assert_eq!(params["serverId"], format!("window/{remote_session}"));
    rig.answer_ask(desktop, ask, json!({ "result": { "content": [] } }));

    // When desktop closes, remote session falls back to phone; when phone also closes, the window
    // closed message is returned instead of Chrome's side-panel message.
    rig.close(desktop);
    let _ = post(&mut rig, 3, &remote_url, request(3, "tools/call"));
    let (ask, params) = asked_mcp(&mut rig, phone);
    assert_eq!(params["serverId"], "window/phone-new");
    rig.answer_ask(phone, ask, json!({ "result": { "content": [] } }));

    rig.close(phone);
    let Some(McpReply::Answer(closed)) = post(&mut rig, 4, &remote_url, request(4, "tools/call"))
    else {
        panic!("expected closed window answer");
    };
    let text = closed["result"]["content"][0]["text"].as_str().unwrap();
    assert!(text.contains("Localix Code window"), "{text}");
    assert!(!text.contains("Chrome's side panel"), "{text}");
}
