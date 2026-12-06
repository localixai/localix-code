//! A harness signed in by ACP's own means through the daemon: a terminal method listed (what it
//! runs stays the daemon's) and run in a terminal the daemon opens for it, an `auth/login` during
//! which the harness asks its client a link and a form tied to that request, and one the client
//! cancels while its link is open. The fake agent needs a sign-in here (`FAKE_AGENT_AUTH`, set by
//! its definition, so a terminal sign-in carries it too: the fake's `--login` says it signed in
//! only when run with it and its method's own variable).

use localixd_conformance::{Daemon, Failure, Home, Outcome, ensure};
use serde_json::{Value, json};

const TERMINAL: &str = "sign_in_terminal_method_listed";
const LINK: &str = "sign_in_link_and_form_answered";
const CANCELLED: &str = "sign_in_cancelled";

/// The fake's definition sets `FAKE_AGENT_AUTH`.
pub(crate) fn prepare(case: &str, home: &Home) -> Result<(), Failure> {
    if ![TERMINAL, LINK, CANCELLED].contains(&case) {
        return Ok(());
    }
    let config = home.path().join("harnesses.toml");
    let failed = |error: std::io::Error| Failure(format!("harnesses.toml: {error}"));
    let harnesses = std::fs::read_to_string(&config).map_err(failed)?;
    let set = "env = { FAKE_AGENT_AUTH = \"1\" }\n";
    std::fs::write(&config, format!("{harnesses}{set}")).map_err(failed)
}

/// The terminal's id is the daemon's own, its folder this machine's; the daemon's requests to the
/// client are numbered at random.
pub(crate) fn shape(case: &str) -> Option<(&'static [&'static str], &'static [&'static str])> {
    match case {
        TERMINAL => Some((
            &["/params/cwd", "/result/terminals/0/cwd"],
            &[
                "/result/terminalId",
                "/params/terminalId",
                "/result/terminals/0/terminalId",
            ],
        )),
        // The daemon's withdrawal names its random id of the question it put.
        CANCELLED => Some((&[], &["/params/cwd", "/id", "/params/requestId"])),
        LINK => Some((
            &["/params/session/updatedAt", "/params/cursor"],
            &[
                "/params/cwd",
                "/params/sessionId",
                "/params/session/cwd",
                "/result/sessionId",
                "/id",
            ],
        )),
        _ => None,
    }
}

fn initialize(daemon: &mut Daemon) -> Result<(), Failure> {
    let info = json!({ "name": "localixd-conformance", "version": "0" });
    let capabilities = json!({
        "_meta": localixd_contracts::meta::advertisement(),
        "elicitation": { "form": {}, "url": {} },
    });
    let init = json!({ "protocolVersion": 2, "capabilities": capabilities, "info": info });
    daemon.request("initialize", &init)?;
    Ok(())
}

/// The harness started by a sign-in call lists its methods; its terminal one says only that it is
/// one. Opened as a terminal's source, the daemon runs its program as the definition says: the
/// fake says it signed in and ends with 0.
pub(crate) fn sign_in_terminal_method_listed(daemon: &mut Daemon) -> Outcome {
    initialize(daemon)?;
    let meta = json!({ "ai.localix/harness": { "id": "fake" } });
    let out = daemon.request("auth/logout", &json!({ "_meta": meta }))?;
    ensure(out["result"] == json!({}), || format!("logout: {out}"))?;
    let listed = daemon.request("_ai.localix/harnesses/list", &json!({}))?;
    let terminal = &listed["result"]["harnesses"][0]["authMethods"][2];
    ensure(
        terminal["kind"] == "terminal" && terminal.get("terminal").is_none(),
        || format!("listed: {listed}"),
    )?;
    let source = json!({ "kind": "signIn", "harnessId": "fake", "methodId": "terminal" });
    let cwd = daemon.home().work().display().to_string();
    let open = json!({ "source": source, "cwd": cwd, "cols": 80, "rows": 24 });
    let opened = daemon.request("_ai.localix/terminals/open", &open)?;
    ensure(opened["result"]["terminalId"].is_string(), || {
        format!("opened: {opened}")
    })?;
    daemon.notified("_ai.localix/terminals/frame")?;
    let drawn = daemon.notified("_ai.localix/terminals/frame")?;
    ensure(drawn["lines"][0]["spans"][0]["text"] == "signed in", || {
        format!("the sign-in's screen: {drawn}")
    })?;
    let exited = daemon.notified("_ai.localix/terminals/exited")?;
    ensure(exited["code"] == 0, || format!("exited: {exited}"))?;
    let listed = daemon.request("_ai.localix/terminals/list", &json!({}))?;
    ensure(
        listed["result"]["terminals"][0]["exited"] == json!({ "code": 0 }),
        || format!("terminals: {listed}"),
    )
}

/// The harness asks its client a link, says it completed, then a form, each tied to the
/// client's own `auth/login` by its id; the answers reach it, and a session can then be made.
pub(crate) fn sign_in_link_and_form_answered(daemon: &mut Daemon) -> Outcome {
    initialize(daemon)?;
    let login = json!({ "methodId": "link", "_meta": { "ai.localix/harness": { "id": "fake" } } });
    let id = daemon.call("auth/login", &login)?;
    let link = daemon.asked("elicitation/create")?;
    tied_to(&link, id, "url")?;
    daemon.answer(
        &link["id"],
        "elicitation/create",
        &json!({ "action": "accept" }),
    )?;
    let complete = daemon.notified("elicitation/complete")?;
    ensure(complete["elicitationId"] == "sign-in", || {
        format!("completed: {complete}")
    })?;
    let form = daemon.asked("elicitation/create")?;
    tied_to(&form, id, "form")?;
    let code = json!({ "action": "accept", "content": { "code": "123456" } });
    daemon.answer(&form["id"], "elicitation/create", &code)?;
    let signed = daemon.answered(id, "auth/login")?;
    ensure(signed["result"] == json!({}), || format!("login: {signed}"))?;
    let cwd = daemon.home().work().display().to_string();
    let made = daemon.request("session/new", &json!({ "cwd": cwd, "mcpServers": [] }))?;
    ensure(made["result"]["sessionId"].is_string(), || {
        format!("no session after the sign-in: {made}")
    })
}

/// The client cancels its `auth/login` while the harness's link is open (`$/cancel_request`
/// under its own id): it is answered `-32800` at once; the harness, told, withdraws its link, and
/// the daemon withdraws it from the client under the client's id of the question. Nothing is
/// signed in.
pub(crate) fn sign_in_cancelled(daemon: &mut Daemon) -> Outcome {
    initialize(daemon)?;
    let login = json!({ "methodId": "link", "_meta": { "ai.localix/harness": { "id": "fake" } } });
    let id = daemon.call("auth/login", &login)?;
    let link = daemon.asked("elicitation/create")?;
    tied_to(&link, id, "url")?;
    daemon.notify("$/cancel_request", &json!({ "requestId": id }))?;
    let cancelled = daemon.answered(id, "auth/login")?;
    ensure(cancelled["error"]["code"] == -32800, || {
        format!("cancelled: {cancelled}")
    })?;
    let withdrawn = daemon.notified("$/cancel_request")?;
    ensure(withdrawn["requestId"] == link["id"], || {
        format!("withdrawn: {withdrawn}, asked: {link}")
    })?;
    let cwd = daemon.home().work().display().to_string();
    let made = daemon.request("session/new", &json!({ "cwd": cwd, "mcpServers": [] }))?;
    ensure(made["error"].is_object(), || {
        format!("a session without a sign-in: {made}")
    })
}

/// `asked` is a question of `mode` tied to the client's request `id`.
fn tied_to(asked: &Value, id: u64, mode: &str) -> Outcome {
    let params = &asked["params"];
    ensure(
        params["requestId"] == json!(id)
            && params["mode"] == mode
            && params.get("sessionId").is_none(),
        || format!("asked: {asked}"),
    )
}
