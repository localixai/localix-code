//! The daemon itself as `acp --embedded` answers it (docs/protocol.md "`_ai.localix/daemon/*`"):
//! its facts with no socket, port, log file or link (it serves one client on its stdio and logs
//! to its error output), no lines to read back, a follow taken and stopped, and a restart refused
//! with its reason, as only `localixd serve` restarts itself. What a `serve` answers, and its
//! restart, are `tests/itself.rs`'s.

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

/// Info, logs, a follow on and off, and a restart refused.
pub(crate) fn daemon_info_logs_and_restart_refused(daemon: &mut Daemon) -> Outcome {
    initialize(daemon)?;
    let info = result(&daemon.request("_ai.localix/daemon/info", &json!({}))?)?;
    ensure(
        info["restartable"] == false && info.get("socket").is_none(),
        || format!("{info}"),
    )?;
    let logs = result(&daemon.request("_ai.localix/daemon/logs", &json!({ "lines": 10 }))?)?;
    ensure(logs == json!({ "entries": [] }), || format!("{logs}"))?;
    let follow = "_ai.localix/daemon/logs/follow";
    result(&daemon.request(follow, &json!({ "on": true }))?)?;
    result(&daemon.request(follow, &json!({ "on": false }))?)?;
    let refused = daemon.request("_ai.localix/daemon/restart", &json!({}))?;
    ensure(refused["error"]["code"] == -32600, || format!("{refused}"))
}

/// What a case compares but for: this machine's process, paths and store size, the start and
/// uptime. The restart's refusal is compared whole, its reason included.
pub(crate) fn shape(case: &str) -> Option<(&'static [&'static str], &'static [&'static str])> {
    match case {
        "daemon_info_logs_and_restart_refused" => Some((
            &[
                "/result/daemon/startedAt",
                "/result/daemon/uptimeSeconds",
                "/result/pid",
                "/result/folder",
                "/result/store/path",
                "/result/store/bytes",
                "/result/program/path",
            ],
            &[],
        )),
        _ => None,
    }
}
