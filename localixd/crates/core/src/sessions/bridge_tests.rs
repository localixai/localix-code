//! The bridge's state against a model of it (V1): who serves a chat's server is the connection
//! that last declared it, forgotten when it closes; an address is taken only once given, a chat
//! being made becomes its session's once the store names it; and the servers a harness is given,
//! the bridge's `http` ones only when it advertised `http` MCP servers.

use std::collections::BTreeMap;

use localixd_contracts::frame::ReqId;
use proptest::prelude::*;
use serde_json::{Value, json};

use super::*;

const BASE: &str = "http://127.0.0.1:9/mcp/s";

fn acp(name: &str, id: &str) -> Value {
    json!([{ "type": "acp", "name": name, "serverId": id }])
}

fn caller(conn: u64, req: u64) -> Caller {
    Caller {
        conn: ConnId::new(conn),
        req: ReqId::new(req),
    }
}

#[test]
fn an_acp_server_is_given_as_the_bridges_http_one_and_the_rest_as_they_came() {
    let mut bridge = Bridge::default();
    let stdio = json!({ "type": "stdio", "name": "s", "command": "/bin/x", "args": [], "env": [] });
    let mcp = json!([stdio, { "type": "acp", "name": "the browser", "serverId": "x-1" }]);
    let chat = Chat::Session(SessionId::new("a-b".into()));
    let given = bridge.servers(Some(BASE), &chat, &mcp);
    assert_eq!(given[0], stdio);
    assert_eq!(
        given[1],
        json!({ "type": "http", "name": "the browser", "url": format!("{BASE}/a-b/the%20browser"), "headers": [] })
    );
    assert_eq!(bridge.route("a-b", "the browser"), Some(chat));
    assert_eq!(bridge.route("a-b", "other"), None, "never given");
    assert_eq!(bridge.route("c-d", "the browser"), None, "never given");
    // With no bridge the acp ones are left out, the rest kept.
    assert_eq!(bridge.servers(None, &Chat::New(1), &mcp), json!([stdio]));
}

#[test]
fn the_bridges_servers_reach_only_a_harness_that_advertised_http_ones() {
    let mut bridge = Bridge::default();
    let stdio = json!({ "type": "stdio", "name": "s", "command": "/bin/x", "args": [], "env": [] });
    let own = json!({ "type": "http", "name": "o", "url": "http://127.0.0.1:7/o", "headers": [] });
    let window = json!({ "type": "acp", "name": "window", "serverId": "x-1" });
    let given = bridge.servers(Some(BASE), &Chat::New(1), &json!([stdio, own, window]));
    let bridged = json!({ "type": "http", "name": "window", "url": format!("{BASE}/new-0000000000000001/window"), "headers": [] });
    assert_eq!(given, json!([stdio, own, bridged]));
    let http = json!({ "session": { "mcp": { "stdio": {}, "http": {} } } });
    let stdio_only = json!({ "session": { "mcp": { "stdio": {} } } });
    for (capabilities, sent, left) in [
        (Some(&http), json!([stdio, own, bridged]), 0),
        (Some(&stdio_only), json!([stdio, own]), 1),
        (
            Some(&json!({ "session": { "mcp": { "http": null } } })),
            json!([stdio, own]),
            1,
        ),
        // Not known yet: nothing advertised.
        (None, json!([stdio, own]), 1),
    ] {
        let mut servers = given.clone();
        assert_eq!(
            for_harness(BASE, capabilities, &mut servers),
            left,
            "{capabilities:?}"
        );
        assert_eq!(servers, sent, "{capabilities:?}");
    }
}

#[test]
fn a_chat_being_made_is_its_session_once_the_store_names_it_with_what_was_declared_for_it() {
    let mut bridge = Bridge::default();
    let from = caller(1, 1);
    let chat = bridge.new_chat(from, 0xab);
    assert_eq!(chat, Chat::New(0xab));
    bridge.declare(&chat, from.conn, &acp("b", "x-1"));
    let given = bridge.servers(Some(BASE), &chat, &acp("b", "x-1"));
    assert_eq!(given[0]["url"], format!("{BASE}/new-00000000000000ab/b"));
    assert_eq!(
        bridge.route("new-00000000000000ab", "b"),
        Some(chat.clone())
    );
    assert!(bridge.holder(&chat, "b").is_some());
    bridge.remember((&chat, "b"), Kind::ToolsList, &json!({ "tools": [] }));
    let id = SessionId::new("s-1".into());
    bridge.made(from, &id);
    let session = Chat::Session(id);
    assert_eq!(
        bridge.route("new-00000000000000ab", "b"),
        Some(session.clone())
    );
    assert_eq!(
        bridge.holder(&session, "b").map(|it| it.conn),
        Some(from.conn)
    );
    assert!(bridge.remembered(&session, "b", Kind::ToolsList).is_some());
    assert_eq!(Chat::parse("new-ab"), None, "a drawn number is 16 digits");
    assert_eq!(Chat::parse(""), None);
}

#[test]
fn a_large_result_is_relayed_but_not_kept() {
    let mut bridge = Bridge::default();
    let chat = Chat::New(1);
    let large = json!({ "tools": "x".repeat(REMEMBERED_BYTES) });
    bridge.remember((&chat, "b"), Kind::ToolsList, &large);
    assert!(bridge.remembered(&chat, "b", Kind::ToolsList).is_none());
    bridge.remember((&chat, "b"), Kind::ToolsCall, &json!({}));
    assert!(
        bridge.remembered(&chat, "b", Kind::ToolsCall).is_none(),
        "never a call's"
    );
}

/// One step of a run against the model.
#[derive(Debug, Clone)]
enum Step {
    Declare {
        chat: u8,
        conn: u64,
        name: u8,
        id: u8,
    },
    Close(u64),
}

fn step() -> impl Strategy<Value = Step> {
    prop_oneof![
        (0..3_u8, 1..4_u64, 0..2_u8, 0..4_u8).prop_map(|(chat, conn, name, id)| Step::Declare {
            chat,
            conn,
            name,
            id
        }),
        (1..4_u64).prop_map(Step::Close),
    ]
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 256, rng_seed: proptest::test_runner::RngSeed::Fixed(7), ..ProptestConfig::default() })]

    /// Whatever declarations and closes come, each server is served by the connection that last
    /// declared it and has not closed since, with the id it said then.
    #[test]
    fn the_holder_is_the_latest_declarer_still_open(steps in proptest::collection::vec(step(), 0..40)) {
        let mut bridge = Bridge::default();
        let mut model: BTreeMap<(u8, u8), (u64, String)> = BTreeMap::new();
        for step in steps {
            match step {
                Step::Declare { chat, conn, name, id } => {
                    let server = acp(&format!("n{name}"), &format!("id{id}"));
                    bridge.declare(&Chat::New(u64::from(chat)), ConnId::new(conn), &server);
                    model.insert((chat, name), (conn, format!("id{id}")));
                }
                Step::Close(conn) => {
                    bridge.closed(ConnId::new(conn));
                    model.retain(|_, (holder, _)| *holder != conn);
                }
            }
            for chat in 0..3_u8 {
                for name in 0..2_u8 {
                    let held = bridge
                        .holder(&Chat::New(u64::from(chat)), &format!("n{name}"))
                        .map(|it| (it.conn, it.server.0.to_string()));
                    let expected = model
                        .get(&(chat, name))
                        .map(|(conn, id)| (ConnId::new(*conn), id.clone()));
                    prop_assert_eq!(held, expected);
                }
            }
        }
    }
}
