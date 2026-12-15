//! A resume that names no `acp` server is a read (a client taking a chat's transcript, the
//! handover of one chat to another): it changes no holder of the chat's own servers, and when its
//! harness opens the session again for it, the harness is given the chat's servers as they were
//! last given, so a read never takes a chat's tools from it or from the client that serves them.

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

use localixd_core::{ConnId, Input, McpCall, McpCallId};
use rig::{CWD, Got, Rig};
use serde_json::{Value, json};

const BASE: &str = "http://127.0.0.1:4100/mcp/secret";

/// A session made by `me` with its `window` server: its id and the address the harness was given.
fn made(rig: &mut Rig, me: ConnId) -> (String, String) {
    let servers = json!([{ "type": "acp", "name": "window", "serverId": "srv-1" }]);
    let req = rig.request(
        me,
        "session/new",
        json!({ "cwd": CWD, "mcpServers": servers }),
    );
    let asked = rig.take("session/new");
    let url = asked.params["mcpServers"][0]["url"]
        .as_str()
        .unwrap()
        .to_owned();
    rig.answer(&asked, json!({ "sessionId": "h-1", "configOptions": [] }));
    let got = rig.drain(me);
    let id = Rig::answer_to(&got, req).unwrap()["sessionId"]
        .as_str()
        .unwrap()
        .to_owned();
    (id, url)
}

/// A harness call to `url` (its chat and server, as the shell posts it).
fn call(rig: &mut Rig, number: u64, url: &str) {
    let (chat, server) = url
        .strip_prefix(&format!("{BASE}/"))
        .and_then(|rest| rest.split_once('/'))
        .unwrap();
    rig.feed(Input::Mcp(McpCall {
        id: McpCallId::new(number),
        chat: chat.to_owned(),
        server: server.to_owned(),
        message: json!({ "jsonrpc": "2.0", "id": number, "method": "tools/call", "params": {} }),
    }));
}

/// The `serverId`s `conn` was asked `mcp/message` for.
fn asked_ids(rig: &mut Rig, conn: ConnId) -> Vec<Value> {
    rig.drain(conn)
        .into_iter()
        .filter_map(|got| match got {
            Got::Ask(_, "mcp/message", params) => Some(params["serverId"].clone()),
            Got::Ask(..) | Got::Answer(..) | Got::Note(..) | Got::Withdraw(_) => None,
        })
        .collect()
}

fn read(id: &str) -> Value {
    json!({ "sessionId": id, "cwd": CWD, "mcpServers": [], "replayFrom": { "type": "start" } })
}

#[test]
fn a_read_of_an_open_chat_leaves_its_tools_with_their_client() {
    let mut rig = Rig::new().bridged(BASE);
    let serving = rig.client();
    let (id, url) = made(&mut rig, serving);
    let reader = rig.client();
    rig.request(reader, "session/resume", read(&id));
    call(&mut rig, 1, &url);
    assert_eq!(asked_ids(&mut rig, serving), vec![json!("srv-1")]);
    assert_eq!(asked_ids(&mut rig, reader), Vec::<Value>::new());
}

#[test]
fn a_read_that_opens_the_chat_again_keeps_its_tools_for_the_harness() {
    let mut rig = Rig::new().bridged(BASE);
    let serving = rig.client();
    let (id, _) = made(&mut rig, serving);
    rig.request(serving, "session/close", json!({ "sessionId": id }));
    let closed = rig.take("session/close");
    rig.answer(&closed, json!({}));
    let reader = rig.client();
    rig.request(reader, "session/resume", read(&id));
    let resumed = rig.take("session/resume");
    let given = resumed.params["mcpServers"].as_array().unwrap();
    assert_eq!(given.len(), 1, "the chat's window tool: {given:?}");
    assert_eq!(given[0]["name"], "window");
    let url = given[0]["url"].as_str().unwrap().to_owned();
    assert_eq!(url, format!("{BASE}/{id}/window"), "the chat's own address");
    call(&mut rig, 1, &url);
    assert_eq!(asked_ids(&mut rig, serving), vec![json!("srv-1")]);
    assert_eq!(asked_ids(&mut rig, reader), Vec::<Value>::new());
}

#[test]
fn a_resume_that_names_the_chats_servers_serves_them_from_now() {
    let mut rig = Rig::new().bridged(BASE);
    let first = rig.client();
    let (id, url) = made(&mut rig, first);
    let second = rig.client();
    let servers = json!([{ "type": "acp", "name": "window", "serverId": "srv-2" }]);
    let resume = json!({ "sessionId": id, "cwd": CWD, "mcpServers": servers });
    rig.request(second, "session/resume", resume);
    call(&mut rig, 1, &url);
    assert_eq!(asked_ids(&mut rig, second), vec![json!("srv-2")]);
    assert_eq!(asked_ids(&mut rig, first), Vec::<Value>::new());
}
