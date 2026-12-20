//! How many terminals run at once, as a client meets it (S6), with `daemon.toml` letting one run:
//! a second open while the first runs is refused with the daemon's own code (`-32015`), how many
//! may run and why; once the first one's program ended, it holds no place, so the next open is
//! answered, and the ended one is let go of, its viewer told it is gone (`exited`, `closed`). The
//! fake's terminal command is the test kit's `test-program hex`, which waits for a line.

use localixd_conformance::{Daemon, Failure, Home, Outcome, ensure, test_program};
use serde_json::{Value, json};

const CASE: &str = "terminals_full_until_one_ended";

/// What `test-program hex` writes before it reads.
const READER: &str = "o";

/// The fake's definition gets its terminal command, and one terminal may run at once.
pub(crate) fn prepare(case: &str, home: &Home) -> Result<(), Failure> {
    if case != CASE {
        return Ok(());
    }
    let program = test_program().display().to_string();
    let argv = vec![program, "hex".into(), READER.into()];
    let config = home.path().join("harnesses.toml");
    let failed = |error: std::io::Error| Failure(format!("harnesses.toml: {error}"));
    let harnesses = std::fs::read_to_string(&config).map_err(failed)?;
    let argv = serde_json::to_string(&argv).map_err(|e| Failure(e.to_string()))?;
    std::fs::write(&config, format!("{harnesses}terminal = {argv}\n")).map_err(failed)?;
    (home.settings("[terminals]\nopen = 1\n"))
        .map_err(|error| Failure(format!("daemon.toml: {error}")))
}

/// The terminals' ids are the daemon's own; the folder is a path of this machine.
pub(crate) fn shape(case: &str) -> Option<(&'static [&'static str], &'static [&'static str])> {
    (case == CASE).then_some((
        &["/params/cwd", "/result/terminals/0/cwd"],
        &[
            "/result/terminalId",
            "/params/terminalId",
            "/result/terminals/0/terminalId",
        ],
    ))
}

/// Asks for the fake's terminal: the answer as it came.
fn open(daemon: &mut Daemon) -> Result<Value, Failure> {
    let cwd = daemon.home().work().display().to_string();
    let source = json!({ "kind": "harness", "harnessId": "fake" });
    let open = json!({ "source": source, "cwd": cwd, "cols": 40, "rows": 3 });
    daemon.request("_ai.localix/terminals/open", &open)
}

/// The frames of an opened terminal: its whole screen, then what its program wrote.
fn drawn(daemon: &mut Daemon) -> Outcome {
    let first = daemon.notified("_ai.localix/terminals/frame")?;
    ensure(first["full"] == true, || {
        format!("the first frame: {first}")
    })?;
    daemon.notified("_ai.localix/terminals/frame")?;
    Ok(())
}

pub(crate) fn terminals_full_until_one_ended(daemon: &mut Daemon) -> Outcome {
    let info = json!({ "name": "localixd-conformance", "version": "0" });
    let capabilities = json!({ "_meta": localixd_contracts::meta::advertisement() });
    let init = json!({ "protocolVersion": 2, "capabilities": capabilities, "info": info });
    daemon.request("initialize", &init)?;
    let first = open(daemon)?;
    let id = first["result"]["terminalId"].clone();
    ensure(id.is_string(), || format!("opened: {first}"))?;
    drawn(daemon)?;
    let refused = open(daemon)?;
    ensure(
        refused["error"]["code"] == -32015 && refused["error"]["data"]["most"] == 1,
        || format!("a second while one runs: {refused}"),
    )?;
    let events = json!([{ "type": "text", "text": "a" }, { "type": "key", "code": "Enter" }]);
    let typed = daemon.request(
        "_ai.localix/terminals/input",
        &json!({ "terminalId": id, "events": events }),
    )?;
    ensure(typed["result"] == json!({}), || format!("typed: {typed}"))?;
    daemon.notified("_ai.localix/terminals/frame")?;
    let exited = daemon.notified("_ai.localix/terminals/exited")?;
    ensure(exited["code"] == 0, || format!("exited: {exited}"))?;
    let second = open(daemon)?;
    let next = second["result"]["terminalId"].clone();
    ensure(next.is_string(), || {
        format!("one ended holds no place: {second}")
    })?;
    // The ended one is let go of as the open is taken, so its viewer is told before the answer.
    let gone = json!({ "terminalId": id, "closed": true });
    let told = (daemon.trace().messages()).any(|(_, message)| {
        message["method"] == "_ai.localix/terminals/exited" && message["params"] == gone
    });
    ensure(told, || {
        "the ended one let go of: no exited with closed".to_owned()
    })?;
    drawn(daemon)?;
    let listed = daemon.request("_ai.localix/terminals/list", &json!({}))?;
    let terminals = &listed["result"]["terminals"];
    ensure(
        terminals.as_array().map(Vec::len) == Some(1) && terminals[0]["terminalId"] == next,
        || format!("listed: {listed}"),
    )?;
    let closed = daemon.request(
        "_ai.localix/terminals/close",
        &json!({ "terminalId": next }),
    )?;
    ensure(closed["result"] == json!({}), || {
        format!("closed: {closed}")
    })?;
    daemon.notified("_ai.localix/terminals/exited")?;
    Ok(())
}
