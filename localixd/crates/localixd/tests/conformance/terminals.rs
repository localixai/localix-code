//! A terminal of the daemon's, as a client drives one: a harness's own command opened in the work
//! folder, its screen (a whole frame at once, then the row its output changed) and its end heard
//! by the opener, the list saying how it ended, an attach sent the whole screen the daemon kept,
//! a scroll of a screen with no history, typing into an ended one refused, the close, and a shell
//! refused to a device not granted `terminals.shell` (S1): `local` listed with the owner profile,
//! which names no shell (an unlisted `local` may open one). The fake's terminal command is the test
//! kit's `test-program print`, which writes two characters at once and exits 3 on every system:
//! its one frame is sent when it ends, or earlier on the frame timer, and the messages are the
//! same either way.

use localixd_conformance::{Daemon, Failure, Home, Outcome, ensure, test_program};

use crate::terminal_view::PRINTED;
use serde_json::json;

const CASE: &str = "terminals_opened_attached_closed";
const INPUT: &str = "terminals_input_encoded_and_frames_whole";
const VIEW: &str = "terminals_viewed_selected_found";

/// What `test-program hex` writes before it reads: it asks for the mouse (SGR) and focus
/// reports and shows one letter in a palette colour; then it prints in hex, at once, the one line
/// it reads (echoing nothing), and exits 0.
const READER: &str = "\\e[?1000h\\e[?1006h\\e[?1004h\\e[38;5;208mo\\e[0m";

/// The fake's definition gets its terminal command.
pub(crate) fn prepare(case: &str, home: &Home) -> Result<(), Failure> {
    let program = test_program().display().to_string();
    let argv: Vec<String> = match case {
        CASE => vec![program, "print".into(), "hi".into(), "3".into()],
        INPUT => vec![program, "hex".into(), READER.into()],
        VIEW => vec![program, "print".into(), PRINTED.into(), "0".into()],
        _ => return Ok(()),
    };
    let config = home.path().join("harnesses.toml");
    let failed = |error: std::io::Error| Failure(format!("harnesses.toml: {error}"));
    let harnesses = std::fs::read_to_string(&config).map_err(failed)?;
    let argv = serde_json::to_string(&argv).map_err(|e| Failure(e.to_string()))?;
    let terminal = format!("terminal = {argv}\n");
    std::fs::write(&config, format!("{harnesses}{terminal}")).map_err(failed)?;
    if case != CASE {
        return Ok(());
    }
    let access = home.path().join("access.toml");
    std::fs::write(
        access,
        "[devices.local]\nname = \"This machine\"\nprofile = \"owner\"\n",
    )
    .map_err(|error| Failure(format!("access.toml: {error}")))
}

/// The terminal's id is the daemon's own; the folder is a path of this machine (its real path in
/// the list, which differs from the one given where the temporary folder is a link).
pub(crate) fn shape(case: &str) -> Option<(&'static [&'static str], &'static [&'static str])> {
    [CASE, INPUT, VIEW].contains(&case).then_some((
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
            && drawn["lines"] == json!([{ "id": 1, "y": 0, "spans": [{ "x": 0, "text": "hi" }] }]),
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

/// Input beyond text, as a client sends it to a program that asked for it: focus, the pointer in
/// cells (SGR reports), a key; the program reads them as one line and shows them in hex, and that
/// echo is sent as one frame. The frames say what the program set (the mouse taken, a palette
/// colour by its entry, the whole palette), each row's id, and how the program ended once it has.
pub(crate) fn terminals_input_encoded_and_frames_whole(daemon: &mut Daemon) -> Outcome {
    let info = json!({ "name": "localixd-conformance", "version": "0" });
    let capabilities = json!({ "_meta": localixd_contracts::meta::advertisement() });
    let init = json!({ "protocolVersion": 2, "capabilities": capabilities, "info": info });
    daemon.request("initialize", &init)?;
    let cwd = daemon.home().work().display().to_string();
    let source = json!({ "kind": "harness", "harnessId": "fake" });
    let open = json!({ "source": source, "cwd": cwd, "cols": 60, "rows": 3 });
    let opened = daemon.request("_ai.localix/terminals/open", &open)?;
    let id = opened["result"]["terminalId"].clone();
    let first = daemon.notified("_ai.localix/terminals/frame")?;
    ensure(
        first["colors"]["palette"].as_array().map(Vec::len) == Some(256),
        || format!("the first frame's palette: {first}"),
    )?;
    let set = daemon.notified("_ai.localix/terminals/frame")?;
    ensure(
        set["mouseTaken"] == true && set["styles"][0]["fgIndex"] == 208,
        || format!("the frame of what it set: {set}"),
    )?;
    let events = json!([
        { "type": "focus", "on": true },
        { "type": "mouse", "action": "press", "button": "left", "x": 3, "y": 1 },
        { "type": "mouse", "action": "release", "button": "left", "x": 3, "y": 1 },
        { "type": "key", "code": "Enter" },
    ]);
    let typed = daemon.request(
        "_ai.localix/terminals/input",
        &json!({ "terminalId": id, "events": events }),
    )?;
    ensure(typed["result"] == json!({}), || format!("typed: {typed}"))?;
    let echoed = daemon.notified("_ai.localix/terminals/frame")?;
    let hex = "1b5b491b5b3c303b343b324d1b5b3c303b343b326d";
    ensure(echoed["lines"][0]["spans"][1]["text"] == hex, || {
        format!("what the program read: {echoed}")
    })?;
    let exited = daemon.notified("_ai.localix/terminals/exited")?;
    ensure(exited["code"] == 0, || format!("exited: {exited}"))?;
    let attached = daemon.request("_ai.localix/terminals/attach", &json!({ "terminalId": id }))?;
    ensure(attached["result"] == json!({}), || {
        format!("attached: {attached}")
    })?;
    let whole = daemon.notified("_ai.localix/terminals/frame")?;
    ensure(whole["ended"] == json!({ "code": 0 }), || {
        format!("the whole screen after the end: {whole}")
    })?;
    daemon.notified("_ai.localix/terminals/exited")?;
    let wheel = json!([{ "type": "wheel", "by": -1, "x": 0, "y": 0 }]);
    let refused = daemon.request(
        "_ai.localix/terminals/input",
        &json!({ "terminalId": id, "events": wheel }),
    )?;
    ensure(refused["error"]["code"] == -32602, || {
        format!("refused: {refused}")
    })?;
    let closed = daemon.request("_ai.localix/terminals/close", &json!({ "terminalId": id }))?;
    ensure(closed["result"] == json!({}), || {
        format!("closed: {closed}")
    })
}
