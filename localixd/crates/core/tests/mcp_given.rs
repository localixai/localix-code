//! Which of a client's MCP servers a harness is given: its own (`acp`) ones as the bridge's `http`
//! servers only when the daemon runs a bridge and the harness advertised `http` MCP servers in its
//! `initialize` answer (ACP gives an agent an `http` server only then), the rest as they came. The
//! core in process, the harness played by the test.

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

use rig::{CWD, Rig};
use serde_json::{Value, json};

const BASE: &str = "http://127.0.0.1:4100/mcp/secret";

fn browser(id: &str) -> Value {
    json!({ "type": "acp", "name": "browser", "serverId": id })
}

#[test]
fn without_a_bridge_a_clients_acp_servers_are_left_out_for_the_harness() {
    let mut rig = Rig::new();
    let me = rig.client();
    let mixed = json!([
        { "type": "http", "name": "x", "url": "https://mcp.example.com/", "headers": [] },
        browser("srv-1"),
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

#[test]
fn a_harness_that_takes_no_http_servers_is_sent_none_of_the_bridges() {
    let mut rig = Rig::new().bridged(BASE);
    rig.harness_caps = json!({ "session": { "mcp": { "stdio": {} } } });
    let me = rig.client();
    let stdio = json!({ "type": "stdio", "name": "s", "command": "/bin/x" });
    let mcp = json!([browser("srv-1"), stdio]);
    let req = rig.request(me, "session/new", json!({ "cwd": CWD, "mcpServers": mcp }));
    let asked = rig.take("session/new");
    assert_eq!(
        asked.params["mcpServers"],
        json!([stdio]),
        "the rest as it came"
    );
    rig.answer(&asked, json!({ "sessionId": "h-1", "configOptions": [] }));
    assert!(Rig::answer_to(&rig.drain(me), req).unwrap()["sessionId"].is_string());
    let cut = rig.logs.iter().filter(|log| log.event == "mcp.not_given");
    assert_eq!(cut.count(), 1, "said once: {:?}", rig.logs);
}
