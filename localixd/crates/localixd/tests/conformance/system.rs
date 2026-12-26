//! An application's own question (`ai.localix/kind` `system`, LXD-062), as its whole conversation: the
//! session says what it is, answers as any does, is in no list during its turn or after, and is no
//! more once it is closed.

use localixd_conformance::{Daemon, Outcome, ensure};
use serde_json::json;

/// What of the case's trace is noise and what is an id or a temporary folder, renamed by first
/// appearance; `None` for the cases of other files.
pub(crate) fn shape(case: &str) -> Option<(&'static [&'static str], &'static [&'static str])> {
    (case == "session_system_asked_and_gone").then_some((NOISE, IDS))
}

/// The moments of its updates.
const NOISE: &[&str] = &["/params/_meta/ai.localix~1at"];

/// The session's ids, its folder, its prompt's key, and the cursors (a random epoch per daemon).
const IDS: &[&str] = &[
    "/params/cwd",
    "/params/sessionId",
    "/params/_meta/ai.localix~1cursor",
    "/params/update/_meta/ai.localix~1prompt/idempotencyKey",
    "/result/sessionId",
    "/result/_meta/ai.localix~1list/cursor",
    "/error/data/sessionId",
];

pub(crate) fn session_system_asked_and_gone(daemon: &mut Daemon) -> Outcome {
    let info = json!({ "name": "localixd-conformance", "version": "0" });
    let capabilities = json!({ "_meta": localixd_contracts::meta::advertisement() });
    daemon.request(
        "initialize",
        &json!({ "protocolVersion": 2, "capabilities": capabilities, "info": info }),
    )?;
    let cwd = crate::v1::work(daemon);
    let kind = json!({ "ai.localix/kind": "system" });
    let made = daemon.request(
        "session/new",
        &json!({ "cwd": cwd, "mcpServers": [], "_meta": kind }),
    )?;
    ensure(
        made["result"]["_meta"]["ai.localix/kind"] == "system",
        || format!("its kind: {made}"),
    )?;
    let id = &made["result"]["sessionId"];
    crate::reopen::turn(daemon, id, "hi")?;
    let listed = daemon.request("session/list", &json!({}))?;
    ensure(listed["result"]["sessions"] == json!([]), || {
        format!("in a list: {listed}")
    })?;
    daemon.request("session/close", &json!({ "sessionId": id }))?;
    let again = json!({ "sessionId": id, "cwd": cwd, "mcpServers": [] });
    let gone = daemon.request("session/resume", &again)?;
    ensure(gone["error"]["code"] == -32002, || {
        format!("still there: {gone}")
    })
}
