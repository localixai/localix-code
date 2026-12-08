//! A connection's own view of a terminal, as a client drives it: a word selected (its row's
//! `selected` in the next frame, sent at once) and copied, a find over the screen (its matches in
//! the next frame, where it is in the answer), the address a cell links to, a cell outside the
//! rows shown refused, and the screen followed again. The fake's terminal command (the test kit's
//! `test-program print`) writes three lines and exits 0, so the screen does not change under the
//! calls.

use localixd_conformance::{Daemon, Outcome, ensure};
use serde_json::{Value, json};

/// What the program writes (its escapes read as `printf` reads them): two words, an address,
/// and a word in two cases.
pub(crate) const PRINTED: &str = "one two\\r\\nsee https://example.com/x\\r\\nab AB";

/// `_ai.localix/terminals/<method>` on `id` with `more` params.
fn on(
    daemon: &mut Daemon,
    method: &str,
    id: &Value,
    more: Value,
) -> Result<Value, localixd_conformance::Failure> {
    let mut params = json!({ "terminalId": id });
    if let (Some(params), Value::Object(more)) = (params.as_object_mut(), more) {
        params.extend(more);
    }
    daemon.request(&format!("_ai.localix/terminals/{method}"), &params)
}

pub(crate) fn terminals_viewed_selected_found(daemon: &mut Daemon) -> Outcome {
    let info = json!({ "name": "localixd-conformance", "version": "0" });
    let capabilities = json!({ "_meta": localixd_contracts::meta::advertisement() });
    let init = json!({ "protocolVersion": 2, "capabilities": capabilities, "info": info });
    daemon.request("initialize", &init)?;
    let cwd = daemon.home().work().display().to_string();
    let source = json!({ "kind": "harness", "harnessId": "fake" });
    let open = json!({ "source": source, "cwd": cwd, "cols": 40, "rows": 4 });
    let id = daemon.request("_ai.localix/terminals/open", &open)?["result"]["terminalId"].clone();
    daemon.notified("_ai.localix/terminals/frame")?;
    daemon.notified("_ai.localix/terminals/frame")?;
    daemon.notified("_ai.localix/terminals/exited")?;
    let word = json!({ "select": { "action": "word", "x": 5, "y": 0 } });
    ensure(
        on(daemon, "select", &id, word)?["result"] == json!({}),
        || "select".to_owned(),
    )?;
    let selected = daemon.notified("_ai.localix/terminals/frame")?;
    ensure(
        selected["lines"][0]["selected"] == json!({ "from": 4, "to": 6 }),
        || format!("the frame of the selection: {selected}"),
    )?;
    let copied = on(daemon, "copy", &id, json!({}))?;
    ensure(copied["result"] == json!({ "text": "two" }), || {
        format!("copied: {copied}")
    })?;
    let find = json!({ "find": { "type": "query", "text": "ab" } });
    let found = on(daemon, "find", &id, find)?;
    ensure(found["result"] == json!({ "at": 2, "total": 2 }), || {
        format!("found: {found}")
    })?;
    let marked = daemon.notified("_ai.localix/terminals/frame")?;
    ensure(
        marked["current"] == json!({ "y": 2, "from": 3, "to": 4 }),
        || format!("the frame of the find: {marked}"),
    )?;
    let link = on(daemon, "linkAt", &id, json!({ "x": 8, "y": 1 }))?;
    ensure(
        link["result"]
            == json!({
                "uri": "https://example.com/x",
                "stretches": [{ "y": 1, "from": 4, "to": 24 }],
            }),
        || format!("linked: {link}"),
    )?;
    let outside = json!({ "select": { "action": "start", "x": 40, "y": 0 } });
    let refused = on(daemon, "select", &id, outside)?;
    ensure(refused["error"]["code"] == -32602, || {
        format!("refused: {refused}")
    })?;
    let back = on(daemon, "scrollTo", &id, json!({}))?;
    ensure(back["result"] == json!({}), || format!("scrolled: {back}"))?;
    let closed = daemon.request("_ai.localix/terminals/close", &json!({ "terminalId": id }))?;
    ensure(closed["result"] == json!({}), || {
        format!("closed: {closed}")
    })
}
