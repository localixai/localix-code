//! A terminal of the daemon's, as a client drives one: a harness's own command opened in the work
//! folder, its screen (a whole frame at once, then the row its output changed) and its end heard
//! by the opener, the list saying how it ended, an attach sent the whole screen the daemon kept,
//! a scroll of a screen with no history, typing into an ended one refused, the close, and a shell
//! refused to a device not granted `terminals.shell` (S1). The fake's terminal command is a shell
//! line that writes two characters at once and exits 3: its one frame is sent when it ends, or
//! earlier on the frame timer, and the messages are the same either way.

use localixd_conformance::{Daemon, Failure, Home, Outcome, ensure};
use serde_json::json;

const CASE: &str = "terminals_opened_attached_closed";

/// The fake's definition gets its terminal command.
pub(crate) fn prepare(case: &str, home: &Home) -> Result<(), Failure> {
    if case != CASE {
        return Ok(());
    }
    let config = home.path().join("harnesses.toml");
    let failed = |error: std::io::Error| Failure(format!("harnesses.toml: {error}"));
    let harnesses = std::fs::read_to_string(&config).map_err(failed)?;
    let terminal = "terminal = [\"/bin/sh\", \"-c\", \"printf hi; exit 3\"]\n";
    std::fs::write(&config, format!("{harnesses}{terminal}")).map_err(failed)
}

/// The terminal's id is the daemon's own; the folder is a path of this machine (its real path in
/// the list, which differs from the one given where the temporary folder is a link).
pub(crate) fn shape(case: &str) -> Option<(&'static [&'static str], &'static [&'static str])> {
    (case == CASE).then_some((
        &["/params/cwd", "/result/terminals/0/cwd"],
        &[
            "/result/terminalId",
            "/params/terminalId",
            "/result/terminals/0/terminalId",
            "/error/data/terminalId",
        ],
    ))
}

pub(crate) fn terminals_opened_attached_closed(daemon: &mut Daemon) -> Outcome {
    let info = json!({ "name": "localixd-conformance", "version": "0" });
    let capabilities = json!({ "_meta": localixd_contracts::meta::advertisement() });
    let init = json!({ "protocolVersion": 2, "capabilities": capabilities, "info": info });
    daemon.request("initialize", &init)?;
    let cwd = daemon.home().work().display().to_string();
    let source = json!({ "kind": "harness", "harnessId": "fake" });
    let open = json!({ "source": source, "cwd": cwd, "cols": 80, "rows": 24 });
    let opened = daemon.request("_ai.localix/terminals/open", &open)?;
    let id = opened["result"]["terminalId"].clone();
    ensure(id.is_string(), || format!("opened: {opened}"))?;
    let first = daemon.notified("_ai.localix/terminals/frame")?;
    ensure(first["full"] == true && first["rows"] == 24, || {
        format!("the first frame: {first}")
    })?;
    let drawn = daemon.notified("_ai.localix/terminals/frame")?;
    ensure(
        drawn["full"] == false
            && drawn["lines"] == json!([{ "y": 0, "spans": [{ "x": 0, "text": "hi" }] }]),
        || format!("the frame of its output: {drawn}"),
    )?;
    let exited = daemon.notified("_ai.localix/terminals/exited")?;
    ensure(exited["code"] == 3, || format!("exited: {exited}"))?;
    let listed = daemon.request("_ai.localix/terminals/list", &json!({}))?;
    let entry = &listed["result"]["terminals"][0];
    ensure(entry["exited"] == json!({ "code": 3 }), || {
        format!("listed: {listed}")
    })?;
    let attached = daemon.request("_ai.localix/terminals/attach", &json!({ "terminalId": id }))?;
    ensure(attached["result"] == json!({}), || {
        format!("attached: {attached}")
    })?;
    let whole = daemon.notified("_ai.localix/terminals/frame")?;
    ensure(
        whole["full"] == true && whole["lines"][0]["spans"][0]["text"] == "hi",
        || format!("the whole screen on attach: {whole}"),
    )?;
    daemon.notified("_ai.localix/terminals/exited")?;
    let scroll = json!({ "terminalId": id, "by": -5 });
    let scrolled = daemon.request("_ai.localix/terminals/scroll", &scroll)?;
    ensure(scrolled["result"] == json!({}), || {
        format!("scrolled: {scrolled}")
    })?;
    let input = json!({ "terminalId": id, "events": [{ "type": "text", "text": "hi" }] });
    let typed = daemon.request("_ai.localix/terminals/input", &input)?;
    ensure(typed["error"]["code"] == -32602, || {
        format!("typed: {typed}")
    })?;
    let closed = daemon.request("_ai.localix/terminals/close", &json!({ "terminalId": id }))?;
    ensure(closed["result"] == json!({}), || {
        format!("closed: {closed}")
    })?;
    let listed = daemon.request("_ai.localix/terminals/list", &json!({}))?;
    ensure(listed["result"]["terminals"] == json!([]), || {
        format!("listed after the close: {listed}")
    })?;
    let source = json!({ "kind": "harness", "harnessId": "fake" });
    let nowhere = json!({ "source": source, "cols": 80, "rows": 24 });
    let refused = daemon.request("_ai.localix/terminals/open", &nowhere)?;
    ensure(refused["error"]["code"] == -32602, || {
        format!("a harness with no folder: {refused}")
    })?;
    let shell = json!({ "source": { "kind": "shell" }, "cwd": cwd, "cols": 80, "rows": 24 });
    let refused = daemon.request("_ai.localix/terminals/open", &shell)?;
    ensure(
        refused["error"]["code"] == -32003
            && refused["error"]["data"]["capability"] == "terminals.shell",
        || format!("a shell: {refused}"),
    )
}
