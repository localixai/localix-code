//! The person's projects (docs/protocol.md "`_ai.localix/projects/*`"): one list for the
//! machine, kept in `daemon.db`. A folder inside a repository opened as the repository, a plain
//! folder as itself, each change told (`projects/changed`); one pinned first, one forgotten, a
//! folder that is not there refused, a close answered, and the list still there for a daemon
//! started again on the same folder.

use localixd_conformance::{Daemon, Failure, Outcome, ensure};
use serde_json::{Value, json};

fn initialize(daemon: &mut Daemon) -> Outcome {
    let info = json!({ "name": "localixd-conformance", "version": "0" });
    let capabilities = json!({ "_meta": localixd_contracts::meta::advertisement() });
    let init = json!({ "protocolVersion": 2, "capabilities": capabilities, "info": info });
    daemon.request("initialize", &init)?;
    Ok(())
}

fn result(answer: &Value) -> Result<Value, Failure> {
    ensure(answer.get("result").is_some(), || {
        format!("refused: {answer}")
    })?;
    Ok(answer["result"].clone())
}

/// A change: its answer, then the list told.
fn change(daemon: &mut Daemon, method: &str, params: &Value) -> Result<Value, Failure> {
    let kept = result(&daemon.request(method, params)?)?;
    daemon.notified("_ai.localix/projects/changed")?;
    Ok(kept)
}

/// The roots of a list, in order.
fn roots(listed: &Value) -> Vec<String> {
    let projects = listed["projects"].as_array().cloned().unwrap_or_default();
    projects
        .iter()
        .map(|project| project["name"].as_str().unwrap_or("").to_owned())
        .collect()
}

/// Opened, pinned, forgotten, refused and closed, and the list there after a restart.
pub(crate) fn projects_opened_pinned_and_kept(daemon: &mut Daemon) -> Outcome {
    initialize(daemon)?;
    let work = <localixd_os::Native as localixd_os::Places>::real(daemon.home().work())
        .map_err(|error| Failure(format!("the work folder: {error}")))?;
    for folder in ["app/.git", "app/src", "notes"] {
        std::fs::create_dir_all(work.join(folder))
            .map_err(|error| Failure(format!("{folder}: {error}")))?;
    }
    let path = |folder: &str| json!({ "path": work.join(folder).display().to_string() });
    let empty = result(&daemon.request("_ai.localix/projects/list", &json!({}))?)?;
    ensure(roots(&empty).is_empty(), || format!("{empty}"))?;
    let app = change(daemon, "_ai.localix/projects/open", &path("app/src"))?;
    ensure(
        app["project"]["name"] == "app" && app["project"]["repo"] == true,
        || format!("not the repository: {app}"),
    )?;
    change(daemon, "_ai.localix/projects/open", &path("notes"))?;
    let mut pin = path("app");
    pin["pinned"] = json!(true);
    let pinned = change(daemon, "_ai.localix/projects/pin", &pin)?;
    ensure(roots(&pinned) == ["app", "notes"], || format!("{pinned}"))?;
    let gone = daemon.request("_ai.localix/projects/open", &path("gone"))?;
    ensure(gone["error"]["code"] == -32602, || format!("{gone}"))?;
    result(&daemon.request("_ai.localix/projects/close", &path("app"))?)?;
    let forgotten = change(daemon, "_ai.localix/projects/forget", &path("notes"))?;
    ensure(roots(&forgotten) == ["app"], || format!("{forgotten}"))?;
    daemon.restart()?;
    initialize(daemon)?;
    let again = result(&daemon.request("_ai.localix/projects/list", &json!({}))?)?;
    ensure(again["projects"] == forgotten["projects"], || {
        format!("{again}")
    })
}

/// What a case compares but for: when each project was opened (noise), and the work folder's
/// paths (ids), which differ between runs.
pub(crate) fn shape(case: &str) -> Option<(&'static [&'static str], &'static [&'static str])> {
    match case {
        "projects_opened_pinned_and_kept" => Some((
            &[
                "/result/project/openedAt",
                "/result/projects/0/openedAt",
                "/result/projects/1/openedAt",
                "/params/projects/0/openedAt",
                "/params/projects/1/openedAt",
            ],
            &["/params/path", "/result/project/path"],
        )),
        _ => None,
    }
}
