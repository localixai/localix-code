//! The starred models (docs/protocol.md "`_ai.localix/models/favorites`"): one list for the
//! machine, kept in `daemon.db`. Starred in order, each change told to the client that made it
//! (`favorites_changed`), unstarred, refused for a value the contract does not take, and still
//! there for a daemon started again on the same folder.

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

/// A star or an unstar: its answer, then the change told.
fn star(daemon: &mut Daemon, value: &str, on: bool) -> Result<Value, Failure> {
    let answer = daemon.request(
        "_ai.localix/models/favorite",
        &json!({ "value": value, "on": on }),
    )?;
    let kept = result(&answer)?;
    let told = daemon.notified("_ai.localix/models/favorites_changed")?;
    ensure(told["favorites"] == kept["favorites"], || {
        format!("told {told}, answered {kept}")
    })?;
    Ok(kept)
}

/// Starred in order, one unstarred, a bad value refused, and the list there after a restart.
pub(crate) fn models_starred_told_and_kept(daemon: &mut Daemon) -> Outcome {
    initialize(daemon)?;
    let empty = result(&daemon.request("_ai.localix/models/favorites", &json!({}))?)?;
    ensure(empty["favorites"] == json!([]), || format!("{empty}"))?;
    star(daemon, "sonnet", true)?;
    star(daemon, "openrouter/x/y:beta", true)?;
    let kept = star(daemon, "gpt-5", true)?;
    ensure(
        kept["favorites"] == json!(["sonnet", "openrouter/x/y:beta", "gpt-5"]),
        || format!("{kept}"),
    )?;
    let kept = star(daemon, "sonnet", false)?;
    ensure(
        kept["favorites"] == json!(["openrouter/x/y:beta", "gpt-5"]),
        || format!("{kept}"),
    )?;
    let empty_value = json!({ "value": "", "on": true });
    let refused = daemon.request("_ai.localix/models/favorite", &empty_value)?;
    ensure(refused["error"]["code"] == -32602, || format!("{refused}"))?;
    daemon.restart()?;
    initialize(daemon)?;
    let again = result(&daemon.request("_ai.localix/models/favorites", &json!({}))?)?;
    ensure(
        again["favorites"] == json!(["openrouter/x/y:beta", "gpt-5"]),
        || format!("{again}"),
    )
}

/// What a case compares but for: the refusal's `data`, serde's message here.
pub(crate) fn shape(case: &str) -> Option<(&'static [&'static str], &'static [&'static str])> {
    match case {
        "models_starred_told_and_kept" => Some((&["/error/data"], &[])),
        _ => None,
    }
}
