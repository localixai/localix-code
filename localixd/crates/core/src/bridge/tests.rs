//! The bridge's state against a model of it (V1): who serves a chat's server is the connection
//! that last declared it, forgotten when it closes; an address is taken only once given, a chat
//! being made becomes its session's once the store names it; and the servers a harness is given,
//! the bridge's `http` ones only when it advertised `http` MCP servers.

use std::collections::BTreeMap;

use localixd_contracts::frame::ReqId;
use proptest::prelude::*;
use serde_json::{Value, json};

use super::*;
use crate::harnesses::for_harness;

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
    let chat = bridge.new_chat(from, 0xab, AskTarget::default());
    assert_eq!(chat, Chat::New(0xab));
    bridge.declare(&chat, from.conn, Place::Desktop, &acp("b", "x-1"));
    let given = bridge.servers(Some(BASE), &chat, &acp("b", "x-1"));
    assert_eq!(given[0]["url"], format!("{BASE}/new-00000000000000ab/b"));
    assert_eq!(
        bridge.route("new-00000000000000ab", "b"),
        Some(chat.clone())
    );
    assert!(bridge.holder(&chat, "b", |_| true).is_some());
    bridge.remember((&chat, "b"), Kind::ToolsList, &json!({ "tools": [] }));
    let id = SessionId::new("s-1".into());
    bridge.made(from, &id);
    let session = Chat::Session(id);
    assert_eq!(
        bridge.route("new-00000000000000ab", "b"),
        Some(session.clone())
    );
    assert_eq!(
        bridge.holder(&session, "b", |_| true).map(|it| it.conn),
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

#[test]
fn a_remote_resume_does_not_steal_window_from_a_local_holder() {
    let mut bridge = Bridge::default();
    let chat = Chat::Session(SessionId::new("s-1".into()));
    let desktop = ConnId::new(1);
    let phone = ConnId::new(2);
    bridge.declare(&chat, desktop, Place::Desktop, &acp("window", "window/s-1"));
    bridge.declare(
        &chat,
        phone,
        Place::Away,
        &acp("window", "window/s-1-phone"),
    );
    let held = bridge.holder(&chat, "window", |_| true);
    assert_eq!(
        held.map(|it| (it.conn, it.server.0.to_string())),
        Some((desktop, "window/s-1".into()))
    );
}

#[test]
fn closing_a_holder_falls_back_to_the_previous_live_holder() {
    let mut bridge = Bridge::default();
    let chat = Chat::Session(SessionId::new("s-1".into()));
    let first = ConnId::new(1);
    let second = ConnId::new(2);
    bridge.declare(&chat, first, Place::Desktop, &acp("browser", "srv-1"));
    bridge.declare(&chat, second, Place::Desktop, &acp("browser", "srv-2"));
    assert_eq!(
        bridge.holder(&chat, "browser", |_| true).map(|it| it.conn),
        Some(second)
    );
    bridge.closed(second);
    assert_eq!(
        bridge
            .holder(&chat, "browser", |_| true)
            .map(|it| (it.conn, it.server.0.to_string())),
        Some((first, "srv-1".into()))
    );
    bridge.closed(first);
    assert!(bridge.holder(&chat, "browser", |_| true).is_none());
}

#[test]
fn a_remote_session_routes_window_to_a_local_window_host_and_falls_back_when_it_closes() {
    let mut bridge = Bridge::default();
    let desktop = ConnId::new(1);
    let phone = ConnId::new(2);
    let desktop_chat = Chat::Session(SessionId::new("s-desktop".into()));
    bridge.declare(
        &desktop_chat,
        desktop,
        Place::Desktop,
        &everywhere("window", "window/s-desktop"),
    );

    let remote_chat = Chat::Session(SessionId::new("s-remote".into()));
    bridge.declare(
        &remote_chat,
        phone,
        Place::Away,
        &acp("window", "window/s-remote-phone"),
    );

    // While desktop is connected, remote session's window calls route to desktop dynamically.
    assert_eq!(
        bridge.holder(&remote_chat, "window", |_| true).map(|it| (
            it.conn,
            it.server.0.to_string(),
            it.local
        )),
        Some((desktop, "window/s-remote".into(), true))
    );

    // Once desktop disconnects, calls fall back cleanly to the remote holder.
    bridge.closed(desktop);
    assert_eq!(
        bridge.holder(&remote_chat, "window", |_| true).map(|it| (
            it.conn,
            it.server.0.to_string(),
            it.local
        )),
        Some((phone, "window/s-remote-phone".into(), false))
    );
}

/// `name` declared as a server its client serves to every chat.
fn everywhere(name: &str, id: &str) -> Value {
    let meta = json!({ "ai.localix/everyChat": true });
    json!([{ "type": "acp", "name": name, "serverId": id, "_meta": meta }])
}

#[test]
fn a_server_said_to_be_every_chats_serves_one_started_elsewhere_whatever_its_name() {
    let mut bridge = Bridge::default();
    let (desk, browser, phone) = (ConnId::new(1), ConnId::new(2), ConnId::new(3));
    let [own, away] = ["s-own", "s-away"].map(|id| Chat::Session(SessionId::new(id.into())));
    bridge.declare(&away, phone, Place::Away, &acp("trades", "p-1"));
    let of = |bridge: &Bridge| {
        let holder = bridge.holder(&away, "trades", |_| true);
        holder.map(|it| (it.conn, it.server.0.to_string()))
    };
    // A server of one chat alone, and one a narrower device calls every chat's, take no other's.
    bridge.declare(&own, desk, Place::Desktop, &acp("trades", "d-1"));
    bridge.declare(&own, browser, Place::Here, &everywhere("trades", "b-1"));
    assert_eq!(of(&bridge), Some((phone, "p-1".into())));

    bridge.declare(&own, desk, Place::Desktop, &everywhere("trades", "d-1"));
    assert_eq!(of(&bridge), Some((desk, "trades/s-away".into())));
    bridge.closed(desk);
    assert_eq!(of(&bridge), Some((phone, "p-1".into())));
}

#[test]
fn a_closed_client_that_gave_no_name_is_not_given_one() {
    let answer = rpc::closed(&json!(1), None, Kind::ToolsCall, None);
    let text = answer["result"]["content"][0]["text"].as_str();
    assert_eq!(
        text,
        Some(
            "The application that serves these tools is not open: open it, with this chat, to use \
             them."
        )
    );
}

/// One entry in the proptest model's holder stack: connection, server id, and whether it is local.
type ModelHolder = (u64, String, bool);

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
        (0..3_u8, 1..5_u64, 0..2_u8, 0..4_u8).prop_map(|(chat, conn, name, id)| Step::Declare {
            chat,
            conn,
            name,
            id
        }),
        (1..5_u64).prop_map(Step::Close),
    ]
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 256, rng_seed: proptest::test_runner::RngSeed::Fixed(7), ..ProptestConfig::default() })]

    /// Whatever declarations and closes come, each server is served by the latest still-open local
    /// declarer, else the latest still-open remote declarer, with the id it said then.
    #[test]
    fn the_holder_is_the_latest_local_else_remote_declarer_still_open(
        steps in proptest::collection::vec(step(), 0..40)
    ) {
        let mut bridge = Bridge::default();
        let mut model: BTreeMap<(u8, u8), Vec<ModelHolder>> = BTreeMap::new();
        for step in steps {
            match step {
                Step::Declare { chat, conn, name, id } => {
                    let place = [Place::Away, Place::Desktop, Place::Here][usize::try_from(conn % 3).unwrap()];
                    let local = place.on_machine();
                    let server = acp(&format!("n{name}"), &format!("id{id}"));
                    bridge.declare(&Chat::New(u64::from(chat)), ConnId::new(conn), place, &server);
                    let stack = model.entry((chat, name)).or_default();
                    stack.retain(|(c, _, _)| *c != conn);
                    stack.push((conn, format!("id{id}"), local));
                }
                Step::Close(conn) => {
                    bridge.closed(ConnId::new(conn));
                    for stack in model.values_mut() {
                        stack.retain(|(c, _, _)| *c != conn);
                    }
                }
            }
            for chat in 0..3_u8 {
                for name in 0..2_u8 {
                    let held = bridge
                        .holder(&Chat::New(u64::from(chat)), &format!("n{name}"), |_| true)
                        .map(|it| (it.conn, it.server.0.to_string()));
                    let expected = model.get(&(chat, name)).and_then(|stack| {
                        stack
                            .iter()
                            .rev()
                            .find(|(_, _, local)| *local)
                            .or_else(|| stack.last())
                            .map(|(conn, id, _)| (ConnId::new(*conn), id.clone()))
                    });
                    prop_assert_eq!(held, expected);
                }
            }
        }
    }
}
