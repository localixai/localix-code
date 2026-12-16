//! A terminal sign-in by each way it ends, through a connection on this machine (`local`): the
//! fake's definition declares its terminal method's flows (`signIn`), each a variant that runs
//! one of the test kit's sign-in programs (`localixd_testkit::agent::login`). Named none, the
//! daemon runs the browser's, whose return the test makes to the program's loopback as a browser
//! on this machine would; asked for, the device code's, approved at its link, and the paste's,
//! whose code is typed into the terminal. Each program says it signed in and ends with 0. The
//! links carry the program's loopback port, which is the run's own.

use localixd_conformance::sign_in::{port_in, visit};
use localixd_conformance::{Daemon, Failure, Home, Outcome, ensure};
use localixd_testkit::agent::login::{PASTED, STATE, USER_CODE};
use serde_json::{Value, json};

const LOOPBACK: &str = "sign_in_flows_listed_and_the_browser_chosen_here";
const DEVICE: &str = "sign_in_device_code_asked_for_here";
const PASTE: &str = "sign_in_code_pasted_here";

/// The fake's definition sets `FAKE_AGENT_AUTH` and declares its terminal method's flows.
pub(crate) fn prepare(case: &str, home: &Home) -> Result<(), Failure> {
    if ![LOOPBACK, DEVICE, PASTE].contains(&case) {
        return Ok(());
    }
    let config = home.path().join("harnesses.toml");
    let failed = |error: std::io::Error| Failure(format!("harnesses.toml: {error}"));
    let harnesses = std::fs::read_to_string(&config).map_err(failed)?;
    let rules = "env = { FAKE_AGENT_AUTH = \"1\" }\n\
        [[harness.signIn]]\nmethod = \"terminal\"\nvariants = [\
        { flow = \"browser\", args = [\"--loopback\"] }, \
        { flow = \"device\", args = [\"--device\"] }, \
        { flow = \"paste\", args = [\"--paste\"] }]\n";
    std::fs::write(&config, format!("{harnesses}{rules}")).map_err(failed)
}

/// The terminal's id is the daemon's own; the lines that show a link carry the program's port.
pub(crate) fn shape(case: &str) -> Option<(&'static [&'static str], &'static [&'static str])> {
    [LOOPBACK, DEVICE, PASTE].contains(&case).then_some((
        &[
            "/params/lines/0/spans/0/text",
            "/params/lines/1/spans/0/text",
            "/params/lines/2/spans/0/text",
        ][..],
        &["/result/terminalId", "/params/terminalId"][..],
    ))
}

/// The text of a frame's lines, joined.
fn text_of(frame: &Value) -> String {
    (frame["lines"].as_array().into_iter().flatten())
        .flat_map(|line| line["spans"].as_array().cloned().unwrap_or_default())
        .filter_map(|span| span["text"].as_str().map(str::to_owned))
        .collect()
}

/// Frames until one shows `wanted`: its whole text.
fn shown(daemon: &mut Daemon, wanted: &str) -> Result<String, Failure> {
    for _ in 0..8 {
        let text = text_of(&daemon.notified("_ai.localix/terminals/frame")?);
        if text.contains(wanted) {
            return Ok(text);
        }
    }
    Err(Failure(format!("no frame showed {wanted:?}")))
}

/// Initialized, the harness started by a sign-in call, its sign-in opened by `flow` (none: the
/// daemon's choice): the terminal and the answer's flow.
fn opened(daemon: &mut Daemon, flow: Option<&str>) -> Result<(Value, Value), Failure> {
    let info = json!({ "name": "localixd-conformance", "version": "0" });
    let capabilities = json!({ "_meta": localixd_contracts::meta::advertisement() });
    let init = json!({ "protocolVersion": 2, "capabilities": capabilities, "info": info });
    daemon.request("initialize", &init)?;
    let meta = json!({ "ai.localix/harness": { "id": "fake" } });
    daemon.request("auth/logout", &json!({ "_meta": meta }))?;
    let source = json!({ "kind": "signIn", "harnessId": "fake", "methodId": "terminal" });
    let mut open = json!({ "source": source, "cols": 80, "rows": 24 });
    if let Some(flow) = flow {
        open["flow"] = json!(flow);
    }
    let opened = daemon.request("_ai.localix/terminals/open", &open)?;
    let result = &opened["result"];
    ensure(result["terminalId"].is_string(), || {
        format!("opened: {opened}")
    })?;
    Ok((result["terminalId"].clone(), result["flow"].clone()))
}

/// The program said it signed in, and ended with 0.
fn signed_in(daemon: &mut Daemon) -> Outcome {
    shown(daemon, "signed in")?;
    let exited = daemon.notified("_ai.localix/terminals/exited")?;
    ensure(exited["code"] == 0, || format!("exited: {exited}"))
}

/// The method lists its flows; opened with none named on this machine, the browser's runs, and
/// the browser's return to the program's loopback signs it in.
pub(crate) fn sign_in_flows_listed_and_the_browser_chosen_here(daemon: &mut Daemon) -> Outcome {
    let (_, flow) = opened(daemon, None)?;
    ensure(flow == "browser", || format!("flow: {flow}"))?;
    let listed = daemon.request("_ai.localix/harnesses/list", &json!({}))?;
    let method = &listed["result"]["harnesses"][0]["authMethods"][2];
    ensure(
        method["flows"] == json!(["browser", "device", "paste"]) && method.get("flow").is_none(),
        || format!("listed: {listed}"),
    )?;
    let link = shown(daemon, "Waiting for the browser")?;
    let port = port_in(&link).ok_or_else(|| Failure(format!("no link in {link:?}")))?;
    let back = visit(port, &format!("/callback?code=fake-code&state={STATE}"))?;
    ensure(back.contains("200"), || format!("the return: {back}"))?;
    signed_in(daemon)
}

/// Asked for by name, the device code's program shows its link and code, and the code approved
/// there (from any device) signs it in.
pub(crate) fn sign_in_device_code_asked_for_here(daemon: &mut Daemon) -> Outcome {
    let (_, flow) = opened(daemon, Some("device"))?;
    ensure(flow == "device", || format!("flow: {flow}"))?;
    let link = shown(daemon, USER_CODE)?;
    let port = port_in(&link).ok_or_else(|| Failure(format!("no link in {link:?}")))?;
    let approved = visit(port, &format!("/device?user_code={USER_CODE}"))?;
    ensure(approved.contains("200"), || format!("approved: {approved}"))?;
    signed_in(daemon)
}

/// Asked for by name, the paste's program shows a link and takes the code typed into its
/// terminal.
pub(crate) fn sign_in_code_pasted_here(daemon: &mut Daemon) -> Outcome {
    let (id, flow) = opened(daemon, Some("paste"))?;
    ensure(flow == "paste", || format!("flow: {flow}"))?;
    shown(daemon, "Code:")?;
    let typed =
        json!({ "terminalId": id, "events": [{ "type": "text", "text": format!("{PASTED}\r") }] });
    let input = daemon.request("_ai.localix/terminals/input", &typed)?;
    ensure(input["result"] == json!({}), || format!("input: {input}"))?;
    signed_in(daemon)
}
