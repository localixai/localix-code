//! Using the computer (docs/protocol.md "`_ai.localix/computer/*`", LXD-043) on a daemon as it is
//! built: no component of the machine is built in, so the mode is unavailable; a client naming
//! another computer protocol is refused; and a begin from the local socket, whose built-in grant
//! never allows `computer.use`, is refused before anything is asked.

use localixd_conformance::{Daemon, Outcome, ensure};
use serde_json::json;

/// Unavailable, another protocol refused, a begin refused for want of the grant.
pub(crate) fn computer_unavailable_and_refused(daemon: &mut Daemon) -> Outcome {
    let info = json!({ "name": "localixd-conformance", "version": "0" });
    let capabilities = json!({ "_meta": localixd_contracts::meta::advertisement() });
    let init = json!({ "protocolVersion": 2, "capabilities": capabilities, "info": info });
    daemon.request("initialize", &init)?;
    let status = daemon.request("_ai.localix/computer/status", &json!({ "version": 1 }))?;
    ensure(status["result"]["state"] == "unavailable", || {
        format!("{status}")
    })?;
    let other = daemon.request("_ai.localix/computer/status", &json!({ "version": 2 }))?;
    ensure(other["error"]["data"]["reason"] == "version", || {
        format!("{other}")
    })?;
    let begin = json!({ "version": 1, "sessionId": "none", "toolCallId": "t-1", "app": "com.example.Notes", "locked": true });
    let refused = daemon.request("_ai.localix/computer/begin", &begin)?;
    ensure(refused["error"]["code"] == -32014, || format!("{refused}"))?;
    ensure(refused["error"]["data"]["reason"] == "not_granted", || {
        format!("{refused}")
    })
}
