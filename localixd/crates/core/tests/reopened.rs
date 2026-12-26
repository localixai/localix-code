//! A session whose harness's process ended is opened there again by what is next asked of it. The
//! harness may start it with options of its own (a mode, for one): whoever watches is told before
//! the prompt goes, so that no client takes the agent to be in a mode that it left. The core in
//! process, the harness answered by the test.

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

use localixd_core::ConnId;
use rig::{CWD, Got, Rig};
use serde_json::{Value, json};

fn mode(now: &str) -> Value {
    json!([{ "type": "select", "configId": "mode", "category": "mode", "name": "Mode",
        "currentValue": now,
        "options": [{ "value": "ask", "name": "Ask" }, { "value": "code", "name": "Code" }] }])
}

/// The modes a client was told of, in order.
fn modes(got: &[Got]) -> Vec<Value> {
    let told = Rig::updates(got).into_iter();
    let told = told.filter(|note| note["update"]["sessionUpdate"] == "config_option_update");
    let options = told.map(|note| note["update"]["configOptions"].clone());
    let mode = |options: Value| {
        let options = options.as_array().unwrap().clone();
        let mode = options.into_iter().find(|one| one["configId"] == "mode");
        mode.unwrap()["currentValue"].clone()
    };
    options.map(mode).collect()
}

/// A session with one turn over, in the mode `ask`, watched by two, its harness's process ended.
fn left_in_ask(rig: &mut Rig) -> (String, [ConnId; 2]) {
    let both = [rig.client(), rig.client()];
    let req = rig.request(
        both[0],
        "session/new",
        json!({ "cwd": CWD, "mcpServers": [] }),
    );
    let new = rig.take("session/new");
    rig.answer(
        &new,
        json!({ "sessionId": "h-1", "configOptions": mode("ask") }),
    );
    let id = Rig::answer_to(&rig.drain(both[0]), req).unwrap()["sessionId"].clone();
    rig.update(
        "h-1",
        &json!({ "sessionUpdate": "state_update", "state": "running" }),
    );
    rig.update(
        "h-1",
        &json!({ "sessionUpdate": "state_update", "state": "idle" }),
    );
    let resume = json!({ "sessionId": id, "cwd": CWD, "mcpServers": [] });
    rig.request(both[1], "session/resume", resume);
    kit::ended(rig, "fake");
    for conn in both {
        rig.drain(conn);
    }
    (id.as_str().unwrap().to_owned(), both)
}

fn prompt(id: &str) -> Value {
    json!({ "sessionId": id, "prompt": [{ "type": "text", "text": "hi" }] })
}

#[test]
fn opened_again_for_a_prompt_in_another_mode_every_watcher_is_told() {
    let mut rig = Rig::new();
    let (id, both) = left_in_ask(&mut rig);
    rig.request(both[0], "session/prompt", prompt(&id));
    let resume = rig.take("session/resume");
    rig.answer(&resume, json!({ "configOptions": mode("code") }));
    assert!(rig.was_asked("session/prompt"));
    for conn in both {
        assert_eq!(modes(&rig.drain(conn)), ["code"]);
    }
}

#[test]
fn opened_again_for_an_option_the_watchers_are_told_what_it_was_opened_with() {
    let mut rig = Rig::new();
    let (id, both) = left_in_ask(&mut rig);
    let set = json!({ "sessionId": id, "configId": "mode", "type": "id", "value": "ask" });
    let req = rig.request(both[0], "session/set_config_option", set);
    let resume = rig.take("session/resume");
    rig.answer(&resume, json!({ "configOptions": mode("code") }));
    let set = rig.take("session/set_config_option");
    rig.answer(&set, json!({ "configOptions": mode("ask") }));
    let got = rig.drain(both[0]);
    assert!(Rig::answer_to(&got, req).is_ok());
    assert_eq!(modes(&got), ["code"], "and the rest in its answer");
    assert_eq!(modes(&rig.drain(both[1])), ["code", "ask"]);
}

#[test]
fn opened_again_as_it_was_nobody_is_told() {
    let mut rig = Rig::new();
    let (id, both) = left_in_ask(&mut rig);
    rig.request(both[0], "session/prompt", prompt(&id));
    let resume = rig.take("session/resume");
    rig.answer(&resume, json!({ "configOptions": mode("ask") }));
    for conn in both {
        assert_eq!(modes(&rig.drain(conn)), [Value::Null; 0]);
    }
}
