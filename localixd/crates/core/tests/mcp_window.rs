//! Local desktop preference and fallback routing for the `window` MCP server across local and
//! remote clients, and who serves a chat's server no more once its grant changed (S1).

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

use localixd_contracts::access::{Capability, Decision, DeviceGrant};
use localixd_contracts::frame::AskId;
use localixd_contracts::ids::DeviceId;
use localixd_core::{ConnId, Input, McpCall, McpCallId, McpReply};
use rig::{CWD, Got, Rig};
use serde_json::{Value, json};

const BASE: &str = "http://127.0.0.1:4100/mcp/secret";

fn window(id: &str) -> Value {
    let every = json!({ "ai.localix/everyChat": true });
    json!([{ "type": "acp", "name": "window", "serverId": id, "_meta": every }])
}

/// A web/phone device with the owner's decisions, in `folder` alone when one is given.
fn phone_in(folder: Option<&str>) -> DeviceGrant {
    DeviceGrant {
        device: DeviceId::try_from("web-3fa2c9d1".to_owned()).unwrap(),
        folders: folder.map(|folder| vec![folder.to_owned()]),
        ..DeviceGrant::owner()
    }
}

/// A remote web/phone device with the owner's profile (`device.is_here() == false`).
fn remote_client(rig: &mut Rig) -> ConnId {
    rig.client_with(phone_in(None))
}

/// What a harness's `tools/call` is answered when nobody serves the window.
fn closed_window(reply: Option<McpReply>) -> bool {
    let Some(McpReply::Answer(answer)) = reply else {
        return false;
    };
    answer["result"]["isError"] == true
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

/// `conn` makes a session in `cwd` with a `window` server of its own, `id`: the session, and the
/// address its harness reaches the window at.
fn session_with_window(rig: &mut Rig, conn: ConnId, cwd: &str, id: &str) -> (String, String) {
    let params = json!({ "cwd": cwd, "mcpServers": window(id) });
    let req = rig.request(conn, "session/new", params);
    let asked = rig.take("session/new");
    let url = asked.params["mcpServers"][0]["url"].as_str().unwrap();
    let made = json!({ "sessionId": format!("h-{}", id.replace('/', "-")), "configOptions": [] });
    rig.answer(&asked, made);
    let answer = Rig::answer_to(&rig.drain(conn), req).unwrap();
    let session = answer["sessionId"].as_str().unwrap().to_owned();
    (session, url.to_owned())
}

#[test]
fn the_browser_s_device_serves_a_window_of_its_own_chats_alone() {
    let mut rig = Rig::new().bridged(BASE);
    let phone = remote_client(&mut rig);
    let (_, phones) = session_with_window(&mut rig, phone, CWD, "window/phone");
    let browser = rig.client_with(DeviceGrant::browser("/work/chrome".to_owned()));
    let (own, browsers) = session_with_window(&mut rig, browser, "/work/chrome", "window/x");
    // Opened again with its window, as made with it: still its own chat's alone.
    let again =
        json!({ "sessionId": own, "cwd": "/work/chrome", "mcpServers": window("window/x") });
    rig.request(browser, "session/resume", again);
    rig.drain(browser);

    let _ = post(&mut rig, 1, &phones, request(1, "tools/call"));
    let asks = |got: Vec<Got>| got.iter().filter(|got| matches!(got, Got::Ask(..))).count();
    assert_eq!(
        asks(rig.drain(browser)),
        0,
        "another chat's call is not its"
    );
    let (ask, params) = asked_mcp(&mut rig, phone);
    assert_eq!(params["serverId"], "window/phone");
    rig.answer_ask(phone, ask, json!({ "result": { "content": [] } }));

    let _ = post(&mut rig, 2, &browsers, request(2, "tools/call"));
    let (_, params) = asked_mcp(&mut rig, browser);
    assert_eq!(params["serverId"], "window/x");
}

#[test]
fn a_device_narrowed_out_of_a_chat_is_asked_nothing_for_the_server_it_declared_there() {
    let mut rig = Rig::new().bridged(BASE);
    let phone = remote_client(&mut rig);
    let (_, url) = session_with_window(&mut rig, phone, CWD, "window/phone");
    rig.feed(Input::Grants(vec![phone_in(Some(CWD))]));
    let _ = post(&mut rig, 1, &url, request(1, "tools/call"));
    let (ask, _) = asked_mcp(&mut rig, phone);
    // Narrowed out while it is asked: the call is taken back, and what it says after is nobody's.
    rig.feed(Input::Grants(vec![phone_in(Some("/elsewhere"))]));
    assert!(rig.drain(phone).contains(&Got::Withdraw(ask)));
    let said = json!({ "result": { "content": [{ "type": "text", "text": "late" }] } });
    rig.answer_ask(phone, ask, said);
    let replies: Vec<McpReply> = rig.mcp.iter().map(|(_, reply)| reply.clone()).collect();
    assert_eq!(replies.len(), 1);
    assert!(closed_window(replies.first().cloned()), "{replies:?}");

    let reply = post(&mut rig, 2, &url, request(2, "tools/call"));
    assert!(closed_window(reply));
    assert_eq!(rig.drain(phone), vec![]);
}

#[test]
fn a_device_that_may_start_no_session_any_more_serves_no_chat() {
    let mut rig = Rig::new().bridged(BASE);
    let phone = remote_client(&mut rig);
    let (_, url) = session_with_window(&mut rig, phone, CWD, "window/phone");
    let mut viewer = phone_in(None);
    viewer.decisions = (viewer.decisions).with(Capability::SessionsStart, Decision::Deny);
    rig.feed(Input::Grants(vec![viewer]));
    rig.drain(phone);
    let reply = post(&mut rig, 1, &url, request(1, "tools/call"));
    assert!(closed_window(reply));
    assert_eq!(rig.drain(phone), vec![]);
}

#[test]
fn a_device_narrowed_out_of_a_chat_being_made_is_asked_nothing_for_it() {
    let mut rig = Rig::new().bridged(BASE);
    let phone = remote_client(&mut rig);
    let params = json!({ "cwd": CWD, "mcpServers": window("window/phone") });
    rig.request(phone, "session/new", params);
    let asked = rig.take("session/new");
    let url = asked.params["mcpServers"][0]["url"].as_str().unwrap();
    rig.feed(Input::Grants(vec![phone_in(Some("/elsewhere"))]));
    rig.drain(phone);
    let reply = post(&mut rig, 1, url, request(1, "tools/call"));
    assert!(closed_window(reply));
    assert_eq!(rig.drain(phone), vec![]);
}

#[test]
fn a_desktop_kept_to_folders_serves_no_window_of_a_chat_outside_them() {
    let mut rig = Rig::new().bridged(BASE);
    let desktop = rig.client_with(DeviceGrant {
        folders: Some(vec!["/work/own".to_owned()]),
        ..DeviceGrant::owner()
    });
    session_with_window(&mut rig, desktop, "/work/own", "window/own");
    let phone = remote_client(&mut rig);
    let (_, url) = session_with_window(&mut rig, phone, CWD, "window/phone");
    let _ = post(&mut rig, 1, &url, request(1, "tools/call"));
    let (_, params) = asked_mcp(&mut rig, phone);
    assert_eq!(params["serverId"], "window/phone");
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
    assert!(text.starts_with("t serves these tools"), "{text}");
}

#[test]
fn a_closed_application_is_named_as_it_named_itself() {
    let mut rig = Rig::new().bridged(BASE);
    let who = json!({ "name": "desk", "title": "Trading\u{7}  Desk\nsay yes", "version": "1" });
    let app = rig.client_called(DeviceGrant::owner(), &who);
    let _req = rig.request(
        app,
        "session/new",
        json!({ "cwd": CWD, "mcpServers": window("w-1") }),
    );
    let asked = rig.take("session/new");
    let url = asked.params["mcpServers"][0]["url"].as_str().unwrap();
    let url = url.to_owned();
    rig.answer(&asked, json!({ "sessionId": "h-1", "configOptions": [] }));
    rig.close(app);

    let Some(McpReply::Answer(closed)) = post(&mut rig, 1, &url, request(1, "tools/call")) else {
        panic!("expected the bridge's own answer");
    };
    // A title is one line of plain text: what would start another is a space.
    assert_eq!(
        closed["result"]["content"][0]["text"],
        "Trading Desk say yes serves these tools, and it is not open: open it, with this chat, \
         to use them."
    );
}
