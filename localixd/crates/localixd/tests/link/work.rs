//! The work over the relay (docs/protocol.md "`work/*`", PLT-016 §3.3): a paired browser and a
//! client on the machine (`localixd acp`) keep one project's tasks in step. A task made on the
//! machine is listed by the browser, the browser's rename is told on the machine, a stream closed
//! while the machine works on catches up on a new one from its cursor (each change once, as it is
//! now), and the browser's device narrowed to another folder finds its old cursor reset and the
//! task unknown. Every message the browser opens is checked against the ACP v2 schema.

use crate::members;
use crate::rig::{Rig, ran_ok};
use localixd_conformance::{Failure, Outcome, ensure};
use serde_json::{Value, json};

fn result(answer: &Value) -> Result<Value, Failure> {
    answer
        .get("result")
        .cloned()
        .ok_or_else(|| Failure(format!("refused: {answer}")))
}

fn folder(rig: &Rig, name: &str) -> Result<String, Failure> {
    let path = rig.home.work().join(name);
    std::fs::create_dir_all(&path).map_err(|error| Failure(format!("{name}: {error}")))?;
    Ok(path.display().to_string())
}

pub(crate) fn link_work_kept_in_step_with_a_client_on_the_machine(rig: &mut Rig) -> Outcome {
    let (browser, mut web) = rig.paired()?;
    let device = web.device().ok_or_else(|| Failure("no device".into()))?;
    let mut local = members::client(rig)?;
    let (app, other) = (folder(rig, "app")?, folder(rig, "other")?);

    let made = json!({ "operationId": "l-1", "root": app, "title": "Review" });
    let task = result(&local.request("_ai.localix/work/create", &made)?)?["work"].clone();
    let listed = result(&web.request("_ai.localix/work/list", &json!({ "root": app }))?)?;
    ensure(listed["work"] == json!([task]), || {
        format!("listed {listed}")
    })?;
    let cursor = listed["cursor"].clone();

    let rename = json!({ "operationId": "w-1", "workId": task["workId"], "revision": 1,
        "title": "From the phone" });
    let renamed = result(&web.request("_ai.localix/work/update", &rename)?)?["work"].clone();
    // A request after the change: what the machine was told comes before its answer.
    local.request("_ai.localix/work/get", &json!({ "workId": task["workId"] }))?;
    let told = local.notes().iter().any(|note| {
        note["method"] == "_ai.localix/work/changed" && note["params"]["work"] == renamed
    });
    ensure(told, || {
        format!("the machine was not told: {:?}", local.notes())
    })?;

    web.stream.close();
    let back = json!({ "operationId": "l-2", "workId": task["workId"], "revision": 2,
        "title": "Back on the desk" });
    let now = result(&local.request("_ai.localix/work/update", &back)?)?["work"].clone();
    let second = json!({ "operationId": "l-3", "root": app, "title": "Second" });
    let second = result(&local.request("_ai.localix/work/create", &second)?)?["work"].clone();
    let mut web = browser.open(rig.relay.stream()?)?.served()?;
    let since = result(&web.request("_ai.localix/work/since", &json!({ "cursor": cursor }))?)?;
    ensure(since["work"] == json!([now, second]), || {
        format!("each change once, as it is now: {since}")
    })?;

    let narrowed = rig.command(&["devices", "set", &device, "--folders", &other])?;
    ran_ok(&narrowed, "devices set --folders")?;
    web.told("_ai.localix/access/changed")?;
    let since = result(&web.request(
        "_ai.localix/work/since",
        &json!({ "cursor": since["cursor"] }),
    )?)?;
    ensure(since["reset"] == true && since["work"] == json!([]), || {
        format!("a cursor from before the grant changed: {since}")
    })?;
    let get = web.request("_ai.localix/work/get", &json!({ "workId": task["workId"] }))?;
    ensure(
        get["error"]["code"] == -32602 && !get.to_string().contains("desk"),
        || format!("unreadable reads as unknown: {get}"),
    )
}
