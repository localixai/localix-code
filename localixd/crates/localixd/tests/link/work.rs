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

    // Pairing gives the browser its grant, which the daemon may read once more a moment later, and
    // every cursor from before a change of the grants is lost: a client lists again then, and so
    // does this one. A cursor taken after the grants settled holds.
    let (mut web, mut cursor) = (web, cursor);
    let mut caught = Value::Null;
    for round in 0..3 {
        web.stream.close();
        let revision = 2 + round;
        let back = json!({ "operationId": format!("l-back-{round}"), "workId": task["workId"],
            "revision": revision, "title": format!("Back on the desk {round}") });
        let now = result(&local.request("_ai.localix/work/update", &back)?)?["work"].clone();
        let second = json!({ "operationId": format!("l-second-{round}"), "root": app,
            "title": format!("Second {round}") });
        let second = result(&local.request("_ai.localix/work/create", &second)?)?["work"].clone();
        web = browser.open(rig.relay.stream()?)?.served()?;
        caught = result(&web.request("_ai.localix/work/since", &json!({ "cursor": cursor }))?)?;
        if caught["reset"] != true {
            ensure(caught["work"] == json!([now, second]), || {
                format!("each change once, as it is now: {caught}")
            })?;
            break;
        }
        let again = result(&web.request("_ai.localix/work/list", &json!({ "root": app }))?)?;
        cursor = again["cursor"].clone();
    }
    ensure(caught["reset"] != true, || {
        format!("a cursor held no round: {caught}")
    })?;
    let since = caught;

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
