//! A harness signed in from another device, over the relay (TERM-148): a paired browser may sign
//! the fake in, whose definition declares its terminal method's flows (`signIn`), each running
//! one of the test kit's sign-in programs (`localixd_testkit::agent::login`). Named none, the
//! daemon runs the device code's, since a browser elsewhere cannot finish a sign-in that returns
//! to this machine's loopback; the code is approved at its link and the program signs in. The
//! terminal is the browser's connection's alone: the machine's own client, which may sign the
//! harness in too, neither lists, attaches to nor types into it. Asked for by name, the paste's
//! takes the code typed from the browser, and the browser's (a return the test makes on this
//! machine) signs in as well.

use crate::browser::Session;
use crate::members;
use crate::rig::{Rig, ran_ok};
use localixd_conformance::sign_in::{port_in, visit};
use localixd_conformance::{Failure, Outcome, ensure};
use localixd_testkit::agent::login::{PASTED, STATE, USER_CODE};
use serde_json::{Value, json};

/// How many messages the browser reads looking for one it waits for.
const MOST: usize = 400;

/// The fake's definition: it needs a sign-in, and declares its terminal method's flows.
fn declare(rig: &Rig) -> Outcome {
    let config = rig.home.path().join("harnesses.toml");
    let failed = |error: std::io::Error| Failure(format!("harnesses.toml: {error}"));
    let harnesses = std::fs::read_to_string(&config).map_err(failed)?;
    let rules = "env = { FAKE_AGENT_AUTH = \"1\" }\n\
        [[harness.signIn]]\nmethod = \"terminal\"\nvariants = [\
        { flow = \"browser\", args = [\"--loopback\"] }, \
        { flow = \"device\", args = [\"--device\"] }, \
        { flow = \"paste\", args = [\"--paste\"] }]\n";
    std::fs::write(&config, format!("{harnesses}{rules}")).map_err(failed)
}

fn result(answer: &Value) -> Result<Value, Failure> {
    (answer.get("result").cloned()).ok_or_else(|| Failure(format!("refused: {answer}")))
}

/// The text of a frame's lines, joined.
fn text_of(frame: &Value) -> String {
    (frame["lines"].as_array().into_iter().flatten())
        .flat_map(|line| line["spans"].as_array().cloned().unwrap_or_default())
        .filter_map(|span| span["text"].as_str().map(str::to_owned))
        .collect()
}

/// The text of the browser's frames of terminal `id` until one shows `wanted`: those already in
/// (a frame may come before the answer a request waited for), then the next.
fn shown(web: &mut Session, id: &Value, wanted: &str) -> Result<String, Failure> {
    let ours = |params: &Value| params["terminalId"] == *id;
    let mut text: String = (web.daemon_messages())
        .filter(|message| message["method"] == "_ai.localix/terminals/frame")
        .filter(|message| ours(&message["params"]))
        .map(|message| text_of(&message["params"]))
        .collect();
    for _ in 0..MOST {
        if text.contains(wanted) {
            return Ok(text);
        }
        let frame = web.told("_ai.localix/terminals/frame")?;
        if ours(&frame) {
            text.push_str(&text_of(&frame));
        }
    }
    Err(Failure(format!("no frame of {id} showed {wanted:?}")))
}

/// The browser's sign-in opened by `flow` (none: the daemon's choice): its terminal and flow.
fn opened(web: &mut Session, flow: Option<&str>) -> Result<(Value, Value), Failure> {
    let source = json!({ "kind": "signIn", "harnessId": "fake", "methodId": "terminal" });
    let mut open = json!({ "source": source, "cols": 80, "rows": 24 });
    if let Some(flow) = flow {
        open["flow"] = json!(flow);
    }
    let opened = result(&web.request("_ai.localix/terminals/open", &open)?)?;
    Ok((opened["terminalId"].clone(), opened["flow"].clone()))
}

/// The program of terminal `id` said it signed in and ended with 0.
fn signed_in(web: &mut Session, id: &Value) -> Outcome {
    shown(web, id, "signed in")?;
    for _ in 0..MOST {
        let exited = web.told("_ai.localix/terminals/exited")?;
        if exited["terminalId"] == *id {
            return ensure(exited["code"] == 0, || format!("exited: {exited}"));
        }
    }
    Err(Failure(format!("{id} never exited")))
}

/// Waits until the browser is told a grant that lets it sign harnesses in.
fn may_sign_in(web: &mut Session) -> Outcome {
    for _ in 0..MOST {
        let changed = web.told("_ai.localix/access/changed")?;
        if changed["access"]["decisions"]["agents.login"] == "allow" {
            return Ok(());
        }
    }
    Err(Failure("the browser was never let sign in".to_owned()))
}

pub(crate) fn link_sign_in_by_a_code_from_another_device(rig: &mut Rig) -> Outcome {
    declare(rig)?;
    let (_browser, mut web) = rig.paired()?;
    let meta = json!({ "ai.localix/harness": { "id": "fake" } });
    let out = web.request("auth/logout", &json!({ "_meta": meta }))?;
    if out.get("result").is_none() {
        // A device paired with no role here is given one that may sign harnesses in.
        let device = web.device().ok_or_else(|| Failure("no device".into()))?;
        let set = rig.command(&["devices", "set", &device, "--profile", "full"])?;
        ran_ok(&set, "devices set")?;
        may_sign_in(&mut web)?;
        result(&web.request("auth/logout", &json!({ "_meta": meta }))?)?;
    }

    // Named no flow from elsewhere, the device code's runs.
    let (id, flow) = opened(&mut web, None)?;
    ensure(flow == "device", || format!("flow: {flow}"))?;
    let link = shown(&mut web, &id, USER_CODE)?;
    // The machine's own client, which may sign the harness in, reaches none of it.
    let mut local = members::client(rig)?;
    let listed = result(&local.request("_ai.localix/terminals/list", &json!({}))?)?;
    ensure(listed["terminals"] == json!([]), || {
        format!("listed: {listed}")
    })?;
    let at = json!({ "terminalId": id });
    for method in ["attach", "text", "snapshot"] {
        let refused = local.request(&format!("_ai.localix/terminals/{method}"), &at)?;
        ensure(refused["error"]["code"] == -32003, || {
            format!("{method}: {refused}")
        })?;
    }
    let typed = json!({ "terminalId": id, "events": [{ "type": "text", "text": "x" }] });
    let refused = local.request("_ai.localix/terminals/input", &typed)?;
    ensure(refused["error"]["code"] == -32003, || {
        format!("input: {refused}")
    })?;
    let port = port_in(&link).ok_or_else(|| Failure(format!("no link in {link:?}")))?;
    let approved = visit(port, &format!("/device?user_code={USER_CODE}"))?;
    ensure(approved.contains("200"), || format!("approved: {approved}"))?;
    signed_in(&mut web, &id)?;

    // Asked for by name: the code pasted from the browser.
    let (id, flow) = opened(&mut web, Some("paste"))?;
    ensure(flow == "paste", || format!("flow: {flow}"))?;
    shown(&mut web, &id, "Code:")?;
    let typed =
        json!({ "terminalId": id, "events": [{ "type": "text", "text": format!("{PASTED}\r") }] });
    result(&web.request("_ai.localix/terminals/input", &typed)?)?;
    signed_in(&mut web, &id)?;

    // And the browser's, whose return to this machine's loopback the test makes.
    let (id, flow) = opened(&mut web, Some("browser"))?;
    ensure(flow == "browser", || format!("flow: {flow}"))?;
    let link = shown(&mut web, &id, "Waiting for the browser")?;
    let port = port_in(&link).ok_or_else(|| Failure(format!("no link in {link:?}")))?;
    let back = visit(port, &format!("/callback?code=fake-code&state={STATE}"))?;
    ensure(back.contains("200"), || format!("the return: {back}"))?;
    signed_in(&mut web, &id)
}
