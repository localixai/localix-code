//! The board on the work (docs/protocol.md "`_ai.localix/work/*`"): a task made in `todo` at its
//! column's end with its first step, taken into `doing` by a named worker (who then holds it) and
//! told, a second take past the project's limit refused with its reason, the limit raised and
//! told as `work/projectChanged`, and the list (of the archived, none: tasks changed in one
//! millisecond list in no fixed order) answering the limit.

use localixd_conformance::{Daemon, Failure, Outcome, ensure};
use serde_json::json;

use crate::work::{change, initialize, result};

/// Made in todo, taken, refused past the limit, the limit raised and told, listed.
pub(crate) fn work_on_the_board(daemon: &mut Daemon) -> Outcome {
    initialize(daemon)?;
    let root = <localixd_os::Native as localixd_os::Places>::real(daemon.home().work())
        .map_err(|error| Failure(format!("the work folder: {error}")))?
        .display()
        .to_string();
    let todo = |op: &str| json!({ "operationId": op, "root": root, "title": op, "column": "todo" });
    let first = change(daemon, "_ai.localix/work/create", &todo("op-1"))?;
    let second = change(daemon, "_ai.localix/work/create", &todo("op-2"))?;
    ensure(
        first["order"] == 1 << 20 && second["order"] == 2 << 20,
        || format!("{first} {second}"),
    )?;
    let worker = json!({ "kind": "worker", "name": "tests" });
    let take = |op: &str, task: &serde_json::Value| {
        json!({ "operationId": op, "workId": task["workId"], "revision": task["revision"],
            "column": "doing", "actor": worker })
    };
    let taken = change(daemon, "_ai.localix/work/update", &take("op-3", &first))?;
    ensure(taken["worker"] == "tests", || format!("{taken}"))?;
    let past = daemon.request("_ai.localix/work/update", &take("op-4", &second))?;
    ensure(past["error"]["code"] == -32602, || format!("{past}"))?;
    let limit = json!({ "operationId": "op-5", "root": root, "doing": 2 });
    let set = result(&daemon.request("_ai.localix/work/limit", &limit)?)?;
    let told = daemon.notified("_ai.localix/work/projectChanged")?;
    ensure(told["project"] == set["project"], || {
        format!("told {told}, answered {set}")
    })?;
    let listed = result(&daemon.request(
        "_ai.localix/work/list",
        &json!({ "root": root, "archived": true }),
    )?)?;
    ensure(listed["doingLimit"] == 2, || format!("{listed}"))?;
    let second = change(daemon, "_ai.localix/work/update", &take("op-6", &second))?;
    ensure(second["column"] == "doing", || format!("{second}"))
}

/// What the case compares but for: when each task was made, changed and stepped (noise), and
/// the ids and the work folder's path, which differ between runs.
pub(crate) fn shape(case: &str) -> Option<(&'static [&'static str], &'static [&'static str])> {
    match case {
        "work_on_the_board" => Some((
            &[
                "/result/work/createdAt",
                "/result/work/updatedAt",
                "/params/work/createdAt",
                "/params/work/updatedAt",
                "/result/work/steps/0/at",
                "/result/work/steps/1/at",
                "/params/work/steps/0/at",
                "/params/work/steps/1/at",
                "/result/work/0/createdAt",
                "/result/work/0/updatedAt",
                "/result/work/0/steps/0/at",
                "/result/work/0/steps/1/at",
                "/result/work/1/createdAt",
                "/result/work/1/updatedAt",
                "/result/work/1/steps/0/at",
            ],
            &[
                "/params/root",
                "/result/work/workId",
                "/result/work/projectId",
                "/result/work/root",
                "/params/work/workId",
                "/params/work/projectId",
                "/params/work/root",
                "/params/workId",
                "/result/work/0/workId",
                "/result/work/0/projectId",
                "/result/work/0/root",
                "/result/work/1/workId",
                "/result/work/1/projectId",
                "/result/work/1/root",
                "/result/project/projectId",
                "/result/project/root",
                "/params/project/projectId",
                "/params/project/root",
                "/result/projectId",
                "/result/cursor",
                "/params/cursor",
            ],
        )),
        _ => None,
    }
}
