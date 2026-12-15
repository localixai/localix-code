//! The person's work (docs/protocol.md "`_ai.localix/work/*`"): a task made in a folder with no
//! chat and told (`work/changed`), the same operation sent again answered as the first time and
//! told to no one, a rename at its revision told, a change at the old revision refused with the
//! task now (`-32013`), the project listed by its folder, and the task still there, by the
//! project's id, for a daemon started again on the same folder; what changed after the first
//! list's cursor given by `work/since`, and that cursor lost in the daemon's next run.

use localixd_conformance::{Daemon, Failure, Outcome, ensure};
use serde_json::{Value, json};

pub(crate) fn initialize(daemon: &mut Daemon) -> Outcome {
    let info = json!({ "name": "localixd-conformance", "version": "0" });
    let capabilities = json!({ "_meta": localixd_contracts::meta::advertisement() });
    let init = json!({ "protocolVersion": 2, "capabilities": capabilities, "info": info });
    daemon.request("initialize", &init)?;
    Ok(())
}

pub(crate) fn result(answer: &Value) -> Result<Value, Failure> {
    ensure(answer.get("result").is_some(), || {
        format!("refused: {answer}")
    })?;
    Ok(answer["result"].clone())
}

/// A change: its answer, then the task told as answered.
pub(crate) fn change(daemon: &mut Daemon, method: &str, params: &Value) -> Result<Value, Failure> {
    let kept = result(&daemon.request(method, params)?)?;
    let told = daemon.notified("_ai.localix/work/changed")?;
    ensure(told["work"] == kept["work"], || {
        format!("told {told}, answered {kept}")
    })?;
    Ok(kept["work"].clone())
}

/// Made, made again, renamed, refused at the old revision, listed, and there after a restart.
pub(crate) fn work_made_renamed_and_kept(daemon: &mut Daemon) -> Outcome {
    initialize(daemon)?;
    let work = <localixd_os::Native as localixd_os::Places>::real(daemon.home().work())
        .map_err(|error| Failure(format!("the work folder: {error}")))?;
    let app = work.join("app");
    std::fs::create_dir_all(&app).map_err(|error| Failure(format!("app: {error}")))?;
    let root = app.display().to_string();
    let none = result(&daemon.request("_ai.localix/work/list", &json!({ "root": root }))?)?;
    ensure(none["work"] == json!([]), || format!("{none}"))?;
    let first = json!({ "cursor": none["cursor"] });
    let made = json!({ "operationId": "op-1", "root": root, "title": "Review the diff" });
    let task = change(daemon, "_ai.localix/work/create", &made)?;
    ensure(task["revision"] == 1, || format!("{task}"))?;
    let again = result(&daemon.request("_ai.localix/work/create", &made)?)?;
    ensure(again["work"] == task, || format!("made twice: {again}"))?;
    let id = task["workId"].clone();
    let rename = json!({ "operationId": "op-2", "workId": id, "revision": 1, "title": "Ship it" });
    let renamed = change(daemon, "_ai.localix/work/update", &rename)?;
    let stale = json!({ "operationId": "op-3", "workId": id, "revision": 1, "archived": true });
    let refused = daemon.request("_ai.localix/work/update", &stale)?;
    ensure(refused["error"]["code"] == -32013, || format!("{refused}"))?;
    ensure(refused["error"]["data"]["work"] == renamed, || {
        format!("{refused}")
    })?;
    let listed = result(&daemon.request("_ai.localix/work/list", &json!({ "root": root }))?)?;
    ensure(listed["work"] == json!([renamed]), || format!("{listed}"))?;
    let missed = result(&daemon.request("_ai.localix/work/since", &first)?)?;
    ensure(missed["work"] == json!([renamed]), || format!("{missed}"))?;
    let project = json!({ "projectId": task["projectId"] });
    daemon.restart()?;
    initialize(daemon)?;
    let kept = result(&daemon.request("_ai.localix/work/list", &project)?)?;
    ensure(kept["work"] == json!([renamed]), || format!("{kept}"))?;
    let lost = result(&daemon.request("_ai.localix/work/since", &first)?)?;
    ensure(lost["reset"] == true, || format!("another run: {lost}"))
}

/// Made, then deleted at its revision: told `work/deleted`, gone for `get`, given by `since` as
/// deleted, and the delete sent again answered as the first time.
pub(crate) fn work_deleted_and_given_by_since(daemon: &mut Daemon) -> Outcome {
    initialize(daemon)?;
    let root = <localixd_os::Native as localixd_os::Places>::real(daemon.home().work())
        .map_err(|error| Failure(format!("the work folder: {error}")))?
        .display()
        .to_string();
    let none = result(&daemon.request("_ai.localix/work/list", &json!({ "root": root }))?)?;
    let first = json!({ "cursor": none["cursor"] });
    let made = json!({ "operationId": "op-1", "root": root, "title": "Throw away" });
    let task = change(daemon, "_ai.localix/work/create", &made)?;
    let delete = json!({ "operationId": "op-2", "workId": task["workId"], "revision": 1 });
    let gone = result(&daemon.request("_ai.localix/work/delete", &delete)?)?;
    let told = daemon.notified("_ai.localix/work/deleted")?;
    ensure(told["deleted"] == gone["deleted"], || {
        format!("told {told}, answered {gone}")
    })?;
    ensure(gone["deleted"]["revision"] == 2, || format!("{gone}"))?;
    let get = daemon.request("_ai.localix/work/get", &json!({ "workId": task["workId"] }))?;
    ensure(get["error"]["code"] == -32602, || format!("{get}"))?;
    let missed = result(&daemon.request("_ai.localix/work/since", &first)?)?;
    ensure(
        missed["work"] == json!([]) && missed["deleted"] == json!([gone["deleted"]]),
        || format!("{missed}"),
    )?;
    let again = result(&daemon.request("_ai.localix/work/delete", &delete)?)?;
    ensure(again == gone, || format!("sent again: {again}"))
}

/// What a case compares but for: when the task was made and changed (noise), and its id, its
/// project's id and the work folder's path (ids), which differ between runs.
pub(crate) fn shape(case: &str) -> Option<(&'static [&'static str], &'static [&'static str])> {
    match case {
        "work_made_renamed_and_kept" => Some((
            &[
                "/result/work/createdAt",
                "/result/work/updatedAt",
                "/params/work/createdAt",
                "/params/work/updatedAt",
                "/error/data/work/createdAt",
                "/error/data/work/updatedAt",
                "/result/work/0/createdAt",
                "/result/work/0/updatedAt",
                "/result/work/steps/0/at",
                "/params/work/steps/0/at",
                "/error/data/work/steps/0/at",
                "/result/work/0/steps/0/at",
            ],
            &[
                "/params/root",
                "/result/work/workId",
                "/result/work/projectId",
                "/result/cursor",
                "/params/cursor",
            ],
        )),
        "work_deleted_and_given_by_since" => Some((
            &[
                "/params/work/createdAt",
                "/params/work/updatedAt",
                "/result/work/createdAt",
                "/result/work/updatedAt",
                "/params/work/steps/0/at",
                "/result/work/steps/0/at",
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
                "/result/deleted/workId",
                "/result/deleted/projectId",
                "/result/deleted/root",
                "/params/deleted/workId",
                "/params/deleted/projectId",
                "/params/deleted/root",
                "/result/deleted/0/workId",
                "/result/deleted/0/projectId",
                "/result/deleted/0/root",
                "/result/cursor",
                "/params/cursor",
            ],
        )),
        _ => None,
    }
}
