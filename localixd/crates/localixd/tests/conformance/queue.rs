//! A session's queue (docs/protocol.md "`_ai.localix/queue/*`"): prompts put while a turn waits on
//! the person, one edited in its place, one read whole, one taken out, each change told whole; the
//! queue given in the answer that opens the session (`ai.localix/queue`); and the next sent as the
//! turn ends. A daemon started again is `queue_sync.rs`'s, on one that runs.

use localixd_conformance::{Daemon, Failure, Outcome, ensure};
use serde_json::{Value, json};

/// What of these traces is a moment or a random id, and what is an id or a folder of the run,
/// renamed by first appearance.
pub(crate) fn shape(case: &str) -> Option<(&'static [&'static str], &'static [&'static str])> {
    match case {
        "queue_put_edited_and_sent" => Some((NOISE, IDS)),
        _ => None,
    }
}

const NOISE: &[&str] = &[
    "/params/_meta/ai.localix~1at",
    "/params/_meta/ai.localix~1cursor",
    "/params/cursor",
    "/params/session/updatedAt",
    "/params/session/_meta/ai.localix~1turn/since",
    "/params/session/_meta/ai.localix~1turn/turnId",
    "/params/update/_meta/ai.localix~1place",
    "/params/update/messageId",
    "/params/queue/prompts/0/at",
    "/params/queue/prompts/1/at",
    "/params/queue/stands",
    "/result/_meta/ai.localix~1queue/prompts/0/at",
    "/result/_meta/ai.localix~1queue/prompts/1/at",
    "/result/_meta/ai.localix~1queue/stands",
];

const IDS: &[&str] = &[
    "/id",
    "/params/cwd",
    "/params/sessionId",
    "/result/sessionId",
];

fn begin(daemon: &mut Daemon) -> Outcome {
    let info = json!({ "name": "localixd-conformance", "version": "0" });
    let params = json!({ "protocolVersion": 2, "capabilities": { "_meta": localixd_contracts::meta::advertisement() }, "info": info });
    daemon.request("initialize", &params)?;
    Ok(())
}

fn made(daemon: &mut Daemon) -> Result<Value, Failure> {
    begin(daemon)?;
    let cwd = daemon.home().work().display().to_string();
    let made = daemon.request("session/new", &json!({ "cwd": cwd, "mcpServers": [] }))?;
    Ok(made["result"]["sessionId"].clone())
}

fn ask(daemon: &mut Daemon, what: &str, params: &Value) -> Result<Value, Failure> {
    daemon.request(&format!("_ai.localix/queue/{what}"), params)
}

/// A prompt of `words` put under `key`; where it stands.
fn put(daemon: &mut Daemon, id: &Value, key: &str, words: &str) -> Result<Value, Failure> {
    let prompt = json!([{ "type": "text", "text": words }]);
    let params = json!({ "sessionId": id, "key": key, "prompt": prompt });
    Ok(ask(daemon, "put", &params)?["result"]["state"].clone())
}

/// The next change of the queue with `keys` in it, in this order.
fn told(daemon: &mut Daemon, keys: &[&str]) -> Result<Value, Failure> {
    loop {
        let changed = daemon.notified("_ai.localix/queue/changed")?;
        let prompts = changed["queue"]["prompts"].as_array().cloned();
        let read: Vec<Value> = (prompts.unwrap_or_default().iter())
            .map(|prompt| prompt["key"].clone())
            .collect();
        if Value::from(read) == json!(keys) {
            return Ok(changed);
        }
    }
}

/// The list says the session's turn is `state`.
fn listed(daemon: &mut Daemon, state: &str) -> Outcome {
    loop {
        let changed = daemon.notified("_ai.localix/sessions/changed")?;
        if changed["session"]["_meta"]["ai.localix/turn"]["state"] == state {
            return Ok(());
        }
    }
}

/// The turn ends: the next `idle` of the session.
fn ended(daemon: &mut Daemon) -> Outcome {
    loop {
        let note = daemon.notified("session/update")?;
        if note["update"]["state"] == "idle" {
            return Ok(());
        }
    }
}

pub(crate) fn queue_put_edited_and_sent(daemon: &mut Daemon) -> Outcome {
    let id = made(daemon)?;
    let state = put(daemon, &id, "q-1", "permit")?;
    ensure(state == "sending", || format!("nothing before it: {state}"))?;
    let question = daemon.asked("session/request_permission")?;
    // Said last of the turn that waits on the person: what follows is the queue's alone.
    listed(daemon, "waiting")?;
    for (key, words) in [("q-2", "say one"), ("q-3", "say two")] {
        let state = put(daemon, &id, key, words)?;
        ensure(state == "waiting", || format!("{key}: {state}"))?;
        daemon.notified("_ai.localix/queue/changed")?;
    }
    let edited = json!({ "sessionId": id, "key": "q-4", "instead": ["q-2"],
        "prompt": [{ "type": "text", "text": "say three" }] });
    ask(daemon, "put", &edited)?;
    told(daemon, &["q-4", "q-3"])?;
    let twice = ask(daemon, "put", &edited)?;
    ensure(twice["result"]["state"] == "waiting", || format!("{twice}"))?;
    let gone = json!({ "sessionId": id, "key": "q-5", "instead": ["q-2"],
        "prompt": [{ "type": "text", "text": "late" }] });
    let refused = ask(daemon, "put", &gone)?;
    ensure(refused["error"]["code"] == -32602, || format!("{refused}"))?;
    let one = json!({ "sessionId": id, "key": "q-3" });
    let whole = ask(daemon, "get", &one)?;
    ensure(whole["result"]["prompt"][0]["text"] == "say two", || {
        format!("{whole}")
    })?;
    ask(daemon, "remove", &one)?;
    told(daemon, &["q-4"])?;
    let again = ask(daemon, "remove", &one)?;
    ensure(
        again["result"] == json!({ "removed": false, "state": "removed" }),
        || format!("{again}"),
    )?;
    let cwd = daemon.home().work().display().to_string();
    let resume = json!({ "sessionId": id, "cwd": cwd, "mcpServers": [] });
    let opened = daemon.request("session/resume", &resume)?;
    let queue = &opened["result"]["_meta"]["ai.localix/queue"];
    ensure(queue["prompts"][0]["key"] == "q-4", || format!("{opened}"))?;
    let allow = json!({ "outcome": { "outcome": "selected", "optionId": "allow" } });
    daemon.answer(&question["id"], "session/request_permission", &allow)?;
    ended(daemon)?;
    ended(daemon)
}
