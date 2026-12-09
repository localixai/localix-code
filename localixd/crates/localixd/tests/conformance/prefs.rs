//! The person's settings (docs/protocol.md "`_ai.localix/prefs/get` and `prefs/set`"): one map
//! for the machine, kept in `daemon.db`. Keys set and set again, each change told to the client
//! that made it (`prefs/changed`), one removed with `null`, a key the contract does not take
//! refused, and the map still there for a daemon started again on the same folder.

use localixd_conformance::{Daemon, Failure, Outcome, ensure};
use serde_json::{Value, json};

fn initialize(daemon: &mut Daemon) -> Outcome {
    let info = json!({ "name": "localixd-conformance", "version": "0" });
    let capabilities = json!({ "_meta": localixd_contracts::meta::advertisement() });
    let init = json!({ "protocolVersion": 2, "capabilities": capabilities, "info": info });
    daemon.request("initialize", &init)?;
    Ok(())
}

fn result(answer: &Value) -> Result<Value, Failure> {
    ensure(answer.get("result").is_some(), || {
        format!("refused: {answer}")
    })?;
    Ok(answer["result"].clone())
}

/// A set or a removal: its answer, then the change told.
fn set(daemon: &mut Daemon, key: &str, value: &Value) -> Result<Value, Failure> {
    let answer = daemon.request(
        "_ai.localix/prefs/set",
        &json!({ "key": key, "value": value }),
    )?;
    let kept = result(&answer)?;
    let told = daemon.notified("_ai.localix/prefs/changed")?;
    ensure(told["prefs"] == kept["prefs"], || {
        format!("told {told}, answered {kept}")
    })?;
    Ok(kept)
}

/// Set, set again and removed, a bad key refused, and the map there after a restart.
pub(crate) fn prefs_set_told_and_kept(daemon: &mut Daemon) -> Outcome {
    initialize(daemon)?;
    let empty = result(&daemon.request("_ai.localix/prefs/get", &json!({}))?)?;
    ensure(empty["prefs"] == json!({}), || format!("{empty}"))?;
    set(daemon, "desktop.theme", &json!("dark"))?;
    set(daemon, "chat.enter-sends", &json!(true))?;
    let location = json!({ "side": "right", "width": 320 });
    set(daemon, "vscode.location", &location)?;
    set(daemon, "desktop.theme", &json!("light"))?;
    let kept = set(daemon, "chat.enter-sends", &Value::Null)?;
    let expected = json!({ "desktop.theme": "light", "vscode.location": location });
    ensure(kept["prefs"] == expected, || format!("{kept}"))?;
    let bad_key = json!({ "key": "Desktop.Theme", "value": 1 });
    let refused = daemon.request("_ai.localix/prefs/set", &bad_key)?;
    ensure(refused["error"]["code"] == -32602, || format!("{refused}"))?;
    daemon.restart()?;
    initialize(daemon)?;
    let again = result(&daemon.request("_ai.localix/prefs/get", &json!({}))?)?;
    ensure(again["prefs"] == expected, || format!("{again}"))
}

/// What a case compares but for: the refusal's `data`, serde's message here.
pub(crate) fn shape(case: &str) -> Option<(&'static [&'static str], &'static [&'static str])> {
    match case {
        "prefs_set_told_and_kept" => Some((&["/error/data"], &[])),
        _ => None,
    }
}
