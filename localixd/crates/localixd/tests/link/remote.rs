//! Work handed from the machine's own client to a browser over the relay (PLT-016, P0.4.2): the
//! client on the machine (the desktop app, `localixd acp`) starts a turn, opens a shell and types
//! in it, is put the agent's question and goes away without answering; the turn goes on (D6). A paired browser opens the session and is put the
//! agent's question, which waited for it, and its answer ends the turn; it finds the task the
//! machine began at the terminal, with no chat and the terminal linked; it reads the folder's
//! changes as git has them; and it finds the terminal the machine left, its screen as it was, and
//! types on in it. Every message the browser opens is checked against the ACP v2 schema. The
//! browser's grant is changed by the command line first, and the case goes on once the daemon told
//! the browser so (its watch takes `access.toml` after the command returned).

use std::process::Command;

use crate::members;
use crate::rig::{Rig, ran_ok};
use localixd_conformance::{Failure, Outcome, ensure};
use serde_json::{Value, json};

/// How many messages the browser reads looking for one it waits for.
const MOST: usize = 400;

fn result(answer: &Value) -> Result<Value, Failure> {
    answer
        .get("result")
        .cloned()
        .ok_or_else(|| Failure(format!("refused: {answer}")))
}

/// A repository in the rig's work folder: `a.txt` committed, then changed.
fn repository(rig: &Rig) -> Result<String, Failure> {
    let root = rig.home.work().join("app");
    std::fs::create_dir_all(&root).map_err(|error| Failure(format!("app: {error}")))?;
    let git = |args: &[&str]| -> Outcome {
        let ran = Command::new("git")
            .args(["-c", "user.name=Test", "-c", "user.email=test@example.com"])
            .args(args)
            .current_dir(&root)
            .output()
            .map_err(|error| Failure(format!("git {args:?}: {error}")))?;
        ensure(ran.status.success(), || format!("git {args:?}: {ran:?}"))
    };
    let write = |text: &str| {
        std::fs::write(root.join("a.txt"), text).map_err(|error| Failure(format!("a.txt: {error}")))
    };
    git(&["init", "-q", "-b", "main"])?;
    write("first\n")?;
    git(&["add", "a.txt"])?;
    git(&["commit", "-q", "-m", "first"])?;
    write("first\nchanged on the machine\n")?;
    Ok(root.display().to_string())
}

/// The text of a terminal frame's lines, joined.
fn text_of(frame: &Value) -> String {
    let lines = frame["lines"].as_array().cloned().unwrap_or_default();
    let spans = lines
        .iter()
        .flat_map(|line| line["spans"].as_array().cloned().unwrap_or_default());
    spans
        .filter_map(|span| span["text"].as_str().map(str::to_owned))
        .collect()
}

/// Whether a message is a frame of terminal `id` showing `wanted`.
fn showing(message: &Value, id: &Value, wanted: &str) -> bool {
    let params = &message["params"];
    message["method"] == "_ai.localix/terminals/frame"
        && params["terminalId"] == *id
        && text_of(params).contains(wanted)
}

/// The browser's frames of terminal `id`, those already in (a frame may come before the answer a
/// request waited for) and then the next, until one shows `wanted`.
fn shows(web: &mut crate::browser::Session, id: &Value, wanted: &str) -> Outcome {
    if web
        .daemon_messages()
        .any(|message| showing(message, id, wanted))
    {
        return Ok(());
    }
    for _ in 0..MOST {
        let frame = web.told("_ai.localix/terminals/frame")?;
        if frame["terminalId"] == *id && text_of(&frame).contains(wanted) {
            return Ok(());
        }
    }
    Err(Failure(format!("no frame of {id} showed {wanted:?}")))
}

/// Waits until the browser is told a grant that lets it use a shell (`_ai.localix/access/changed`):
/// the last of the changes made to it.
fn granted_the_shell(web: &mut crate::browser::Session) -> Outcome {
    for _ in 0..MOST {
        let changed = web.told("_ai.localix/access/changed")?;
        if changed["access"]["decisions"]["terminals.shell"] == "allow" {
            return Ok(());
        }
    }
    Err(Failure(
        "the browser was never granted the shell".to_owned(),
    ))
}

/// What the machine's client left the browser: the session, its shell, the task begun there.
struct Left {
    id: Value,
    terminal: Value,
    task: Value,
    link: Value,
}

/// The machine's client starts a turn whose agent will ask, opens a shell and types in it, begins
/// a task at it with no chat, is put the agent's question and goes away without answering.
fn left_by_the_machine(rig: &Rig, app: &str) -> Result<Left, Failure> {
    let mut local = members::client(rig)?;
    let made = result(&local.request("session/new", &json!({ "cwd": app, "mcpServers": [] }))?)?;
    let id = made["sessionId"].clone();
    let shell = json!({ "source": { "kind": "shell" }, "cwd": app, "cols": 80, "rows": 24 });
    let terminal =
        result(&local.request("_ai.localix/terminals/open", &shell)?)?["terminalId"].clone();
    let typed = json!({ "terminalId": terminal, "events": [{ "type": "text", "text": "echo from-the-desk\r" }] });
    result(&local.request("_ai.localix/terminals/input", &typed)?)?;
    // A task begun at the terminal, with no chat: it links the terminal and nothing else.
    let task = json!({ "operationId": "t-1", "root": app, "title": "From the terminal" });
    let task = result(&local.request("_ai.localix/work/create", &task)?)?["work"].clone();
    let link = json!({ "kind": "terminal", "terminalId": terminal });
    let linked = json!({ "operationId": "t-2", "workId": task["workId"], "revision": 1,
        "addResources": [link] });
    result(&local.request("_ai.localix/work/update", &linked)?)?;
    let prompt = json!({ "sessionId": id, "prompt": [{ "type": "text", "text": "permit" }] });
    local.call("session/prompt", &prompt)?;
    // Put to the machine's client first, it goes away without answering.
    local.asked("session/request_permission")?;
    drop(local);
    Ok(Left {
        id,
        terminal,
        task,
        link,
    })
}

pub(crate) fn link_remote_answers_reads_a_diff_and_types_on_in_a_terminal(
    rig: &mut Rig,
) -> Outcome {
    let (_browser, mut web) = rig.paired()?;
    let device = web.device().ok_or_else(|| Failure("no device".into()))?;
    ran_ok(
        &rig.command(&["devices", "set", &device, "--profile", "full"])?,
        "devices set",
    )?;
    for who in [device.as_str(), "local"] {
        ran_ok(
            &rig.command(&["devices", "allow", who, "terminals.shell"])?,
            "devices allow",
        )?;
    }
    // The commands change `access.toml`; the daemon takes it by its watch, after they returned,
    // and tells the browser its new grant. Only then may it see the terminal a task links.
    granted_the_shell(&mut web)?;
    let app = repository(rig)?;

    let Left {
        id,
        terminal,
        task,
        link,
    } = left_by_the_machine(rig, &app)?;

    // The browser opens the session: the question waited for it; its answer ends the turn.
    result(&web.request(
        "session/resume",
        &json!({ "sessionId": id, "cwd": app, "mcpServers": [] }),
    )?)?;
    let (ask, params) = web.asked_by_daemon("session/request_permission")?;
    ensure(params["sessionId"] == id, || format!("asked {params}"))?;
    web.reply(
        &ask,
        &json!({ "outcome": { "outcome": "selected", "optionId": "allow" } }),
    )?;
    let mut ended = false;
    for _ in 0..MOST {
        let update = web.told("session/update")?;
        if update["update"]["sessionUpdate"] == "state_update"
            && update["update"]["state"] == "idle"
        {
            ensure(update["update"]["stopReason"] == "end_turn", || {
                format!("ended {update}")
            })?;
            ended = true;
            break;
        }
    }
    ensure(ended, || "the turn never ended".to_owned())?;

    // The task begun at the terminal, as the machine left it: no chat, its terminal linked.
    let listed = result(&web.request("_ai.localix/work/list", &json!({ "root": app }))?)?;
    let found = (listed["work"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .into_iter())
    .find(|work| work["workId"] == task["workId"]);
    ensure(
        found.as_ref().is_some_and(|work| {
            work.get("sessionId").is_none() && work["resources"] == json!([link])
        }),
        || format!("the task from the terminal: {listed}"),
    )?;

    // The folder's changes, as git has them.
    let status = result(&web.request("_ai.localix/git/status", &json!({ "root": app }))?)?;
    ensure(status["files"].to_string().contains("a.txt"), || {
        format!("status {status}")
    })?;
    let diff = result(&web.request(
        "_ai.localix/git/diff",
        &json!({ "root": app, "path": "a.txt" }),
    )?)?;
    ensure(
        diff["diff"]
            .as_str()
            .is_some_and(|it| it.contains("+changed on the machine")),
        || format!("diff {diff}"),
    )?;

    types_on(&mut web, &terminal)
}

/// The terminal the machine left: listed, attached, its screen as it was, typed on.
fn types_on(web: &mut crate::browser::Session, terminal: &Value) -> Outcome {
    let listed = result(&web.request("_ai.localix/terminals/list", &json!({}))?)?;
    ensure(
        listed["terminals"]
            .to_string()
            .contains(terminal.as_str().unwrap_or("")),
        || format!("listed {listed}"),
    )?;
    result(&web.request(
        "_ai.localix/terminals/attach",
        &json!({ "terminalId": terminal }),
    )?)?;
    shows(web, terminal, "from-the-desk")?;
    let typed = json!({ "terminalId": terminal, "events": [{ "type": "text", "text": "echo from-the-browser\r" }] });
    result(&web.request("_ai.localix/terminals/input", &typed)?)?;
    shows(web, terminal, "from-the-browser")
}
