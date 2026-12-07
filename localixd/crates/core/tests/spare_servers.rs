//! A spare is made with the MCP servers chats are made with: the last chat of its harness, or of
//! any harness before one, so a client that gives its tools to every chat takes the spare from its
//! second chat on, also in a harness it moves to. The core in process, the harness answered by
//! the test.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    reason = "test code: a broken expectation is the test's failure"
)]

#[path = "learned/kit.rs"]
#[allow(
    dead_code,
    reason = "shared by several test targets, each using part of it"
)]
mod kit;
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

use kit::{HOME, boot, ended, learning, offered, started};
use localixd_core::{ConnId, Core};
use rig::{CWD, Rig};
use serde_json::json;

/// A rig whose one harness `fake` was learned (by `session/options`) and stopped: what follows
/// is a client's.
fn learned() -> Rig {
    let mut rig = learning(&["fake"], true);
    rig.harness_caps = json!({ "session": { "options": {}, "close": {} } });
    rig.core = Core::new(boot(&rig, Some(HOME)));
    started(&mut rig);
    let asked = rig.take("session/options");
    rig.answer(&asked, offered(&["m1"]));
    ended(&mut rig, "fake");
    rig
}

/// A client shows a new chat in `cwd`: its options answered, and the spare asked for returned.
fn shown(rig: &mut Rig, me: ConnId, cwd: &str) -> rig::Asked {
    let req = rig.request(me, "session/options", json!({ "cwd": cwd }));
    let options = rig.take("session/options");
    rig.answer(&options, offered(&["m1"]));
    assert!(Rig::answer_to(&rig.drain(me), req).is_ok());
    rig.take("session/new")
}

/// The harness made `asked` as a session `theirs`.
fn made(rig: &mut Rig, asked: &rig::Asked, theirs: &str) {
    let mut answer = offered(&["m1"]);
    answer["sessionId"] = json!(theirs);
    rig.answer(asked, answer);
}

#[test]
fn after_a_session_with_mcp_servers_the_next_spare_has_them_and_the_next_such_chat_takes_it() {
    let mut rig = learned();
    let me = rig.client();
    let mcp =
        json!([{ "type": "http", "name": "x", "url": "https://mcp.example.com/", "headers": [] }]);
    // The first chat with the client's servers: the spare made with none does not fit it.
    let spare = shown(&mut rig, me, CWD);
    made(&mut rig, &spare, "spare-1");
    let _req = rig.request(me, "session/new", json!({ "cwd": CWD, "mcpServers": mcp }));
    let own = rig.take("session/new");
    let sent = own.params["mcpServers"].clone();
    assert_eq!(sent[0]["name"], "x", "asked anew with its servers");
    made(&mut rig, &own, "own-1");
    // The spare is made again with the servers the client gives, the one without let go.
    let next = rig.take("session/new");
    assert_eq!(next.params, json!({ "cwd": CWD, "mcpServers": sent }));
    assert!(
        rig.was_asked("session/close"),
        "the spare with none is closed"
    );
    made(&mut rig, &next, "spare-2");
    // The next chat with the same servers is that spare, at once.
    let req = rig.request(me, "session/new", json!({ "cwd": CWD, "mcpServers": mcp }));
    let answer = Rig::answer_to(&rig.drain(me), req).unwrap();
    let id = answer["sessionId"].as_str().unwrap().to_owned();
    let refill = rig.take("session/new");
    assert_eq!(
        refill.params["mcpServers"], sent,
        "the next spare keeps them"
    );
    let _turn = rig.request(
        me,
        "session/prompt",
        json!({ "sessionId": id, "prompt": [] }),
    );
    assert_eq!(rig.take("session/prompt").params["sessionId"], "spare-2");
    // A new chat shown afterwards keeps that spare: the servers are the ones chats are made with.
    let _ = rig.request(me, "session/options", json!({ "cwd": CWD }));
    assert!(
        !rig.was_asked("session/new"),
        "the spare with the servers stays"
    );
}

#[test]
fn a_harness_with_no_chat_yet_has_its_spare_made_with_the_servers_of_the_last_chat_of_any() {
    let mut rig = learning(&["fake", "codex"], true);
    rig.harness_caps = json!({ "session": { "options": {}, "close": {} } });
    rig.core = Core::new(boot(&rig, Some(HOME)));
    started(&mut rig);
    for _ in 0..2 {
        let asked = rig.take("session/options");
        rig.answer(&asked, offered(&["m1"]));
    }
    ended(&mut rig, "fake");
    ended(&mut rig, "codex");
    let me = rig.client();
    let mcp =
        json!([{ "type": "http", "name": "x", "url": "https://mcp.example.com/", "headers": [] }]);
    let pick = |id: &str| json!({ "ai.localix/harness": { "id": id } });
    // A chat in `fake` with the client's servers.
    let req = rig.request(
        me,
        "session/options",
        json!({ "cwd": CWD, "_meta": pick("fake") }),
    );
    let options = rig.take("session/options");
    rig.answer(&options, offered(&["m1"]));
    assert!(Rig::answer_to(&rig.drain(me), req).is_ok());
    let spare = rig.take("session/new");
    made(&mut rig, &spare, "spare-1");
    let new = json!({ "cwd": CWD, "mcpServers": mcp, "_meta": pick("fake") });
    let _req = rig.request(me, "session/new", new);
    let own = rig.take("session/new");
    let sent = own.params["mcpServers"].clone();
    made(&mut rig, &own, "own-1");
    let _refill = rig.take("session/new");
    // The person moves to `codex`, which has had no chat: its spare has those servers.
    let _req = rig.request(
        me,
        "session/options",
        json!({ "cwd": CWD, "_meta": pick("codex") }),
    );
    let options = rig.take("session/options");
    rig.answer(&options, offered(&["c1"]));
    let spare = rig.take("session/new");
    assert_eq!(spare.params, json!({ "cwd": CWD, "mcpServers": sent }));
}
