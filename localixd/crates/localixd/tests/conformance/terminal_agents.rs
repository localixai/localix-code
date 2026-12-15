//! What an agent reaches at a terminal beyond typing, as a client drives it: a harness's command
//! opened over text restored faint, a settled wait on a program that ended answered `exited` with
//! its code, the history cleared with the screen kept (the viewer sent it whole, the history read
//! after holding the screen alone), a cell's size given with a resize (its screen drawn again), a
//! process that runs in no terminal found in none, and a command line run as the plain shell runs
//! one with the variables given, its end waited for the same way. The fake's terminal command is
//! the test kit's `test-program print`, three lines at once on a screen of two rows; `local` is not
//! listed, so it may open a shell. Each wait is asked once its program's end was heard, so the
//! trace is the same however fast the program is.

use localixd_conformance::{Daemon, Failure, Home, Outcome, ensure, test_program};
use serde_json::{Value, json};

pub(crate) const CASE: &str = "terminals_restored_settled_cleared";

/// The fake's definition gets its terminal command.
pub(crate) fn prepare(case: &str, home: &Home) -> Result<(), Failure> {
    if case != CASE {
        return Ok(());
    }
    let program = test_program().display().to_string();
    let argv = [
        program,
        "print".into(),
        "one\\r\\ntwo\\r\\nthree".into(),
        "0".into(),
    ];
    let config = home.path().join("harnesses.toml");
    let failed = |error: std::io::Error| Failure(format!("harnesses.toml: {error}"));
    let harnesses = std::fs::read_to_string(&config).map_err(failed)?;
    let argv = serde_json::to_string(&argv).map_err(|e| Failure(e.to_string()))?;
    std::fs::write(&config, format!("{harnesses}terminal = {argv}\n")).map_err(failed)
}

/// The terminals' ids are the daemon's own; the folder is a path of this machine.
pub(crate) fn shape(case: &str) -> Option<(&'static [&'static str], &'static [&'static str])> {
    (case == CASE).then_some((
        &["/params/cwd"],
        &["/result/terminalId", "/params/terminalId"],
    ))
}

/// `_ai.localix/terminals/<method>` on `id` with `more` params.
fn on(daemon: &mut Daemon, method: &str, id: &Value, more: Value) -> Result<Value, Failure> {
    let mut params = json!({ "terminalId": id });
    if let (Some(params), Value::Object(more)) = (params.as_object_mut(), more) {
        params.extend(more);
    }
    daemon.request(&format!("_ai.localix/terminals/{method}"), &params)
}

/// A settled wait on `id`, its answer.
fn settled(daemon: &mut Daemon, id: &Value) -> Result<Value, Failure> {
    let wait = json!({ "for": { "kind": "settled" }, "timeoutMs": 5000 });
    Ok(on(daemon, "wait", id, wait)?["result"].clone())
}

pub(crate) fn terminals_restored_settled_cleared(daemon: &mut Daemon) -> Outcome {
    let info = json!({ "name": "localixd-conformance", "version": "0" });
    let capabilities = json!({ "_meta": localixd_contracts::meta::advertisement() });
    let init = json!({ "protocolVersion": 2, "capabilities": capabilities, "info": info });
    daemon.request("initialize", &init)?;
    let cwd = daemon.home().work().display().to_string();
    let source = json!({ "kind": "harness", "harnessId": "fake" });
    let open = json!({ "source": source, "cwd": cwd, "cols": 20, "rows": 2, "restore": "old" });
    let id = daemon.request("_ai.localix/terminals/open", &open)?["result"]["terminalId"].clone();
    let first = daemon.notified("_ai.localix/terminals/frame")?;
    ensure(first["lines"][0]["spans"][0]["text"] == "old", || {
        format!("the restored text: {first}")
    })?;
    daemon.notified("_ai.localix/terminals/frame")?;
    daemon.notified("_ai.localix/terminals/exited")?;
    let ended = settled(daemon, &id)?;
    ensure(
        ended == json!({ "met": true, "exit": 0, "until": "exited" }),
        || format!("settled: {ended}"),
    )?;
    let cleared = on(daemon, "clear", &id, json!({}))?;
    ensure(cleared["result"] == json!({}), || {
        format!("cleared: {cleared}")
    })?;
    let whole = daemon.notified("_ai.localix/terminals/frame")?;
    ensure(whole["full"] == true, || {
        format!("the screen sent whole: {whole}")
    })?;
    let history = on(daemon, "text", &id, json!({ "from": "history" }))?;
    ensure(history["result"]["text"] == "two\nthree", || {
        format!("the history after the clear: {history}")
    })?;
    let sized = json!({ "cols": 20, "rows": 2, "cellWidth": 8, "cellHeight": 16 });
    let resized = on(daemon, "resize", &id, sized)?;
    ensure(resized["result"] == json!({}), || {
        format!("resized: {resized}")
    })?;
    daemon.notified("_ai.localix/terminals/frame")?;
    let of = daemon.request("_ai.localix/terminals/ofProcess", &json!({ "pid": 1 }))?;
    ensure(of["result"] == json!({}), || format!("of process 1: {of}"))?;
    let shell = json!({ "kind": "shell", "command": "exit 7" });
    let env = json!([{ "name": "GREETING", "value": "hi" }]);
    let open = json!({ "source": shell, "cwd": cwd, "cols": 20, "rows": 2, "env": env });
    let ran = daemon.request("_ai.localix/terminals/open", &open)?["result"]["terminalId"].clone();
    daemon.notified("_ai.localix/terminals/frame")?;
    daemon.notified("_ai.localix/terminals/exited")?;
    let ended = settled(daemon, &ran)?;
    ensure(
        ended == json!({ "met": true, "exit": 7, "until": "exited" }),
        || format!("the command line's end: {ended}"),
    )
}
