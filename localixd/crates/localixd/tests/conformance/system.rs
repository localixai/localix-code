//! An application's own sessions (`ai.localix/kind`, LXD-062), each as its whole conversation. A
//! question (`system`) says what it is, answers as any session does, is in no list during its turn or
//! after, and is no more once it is closed. A dialog that stays (`aside`) is as unlisted, is opened
//! again once it was closed, and is no more once it is deleted.

use localixd_conformance::{Daemon, Failure, Outcome, ensure};
use serde_json::{Value, json};

/// What of the case's trace is noise and what is an id or a temporary folder, renamed by first
/// appearance; `None` for the cases of other files.
pub(crate) fn shape(case: &str) -> Option<(&'static [&'static str], &'static [&'static str])> {
    let ours = [
        "session_system_asked_and_gone",
        "session_aside_asked_left_and_gone_on_with",
    ];
    ours.contains(&case).then_some((NOISE, IDS))
}

/// The moments of its updates.
const NOISE: &[&str] = &["/params/_meta/ai.localix~1at"];

/// The session's ids, its folder, its prompt's key, and the cursors (a random epoch per daemon).
const IDS: &[&str] = &[
    "/params/cwd",
    "/params/sessionId",
    "/params/_meta/ai.localix~1cursor",
    "/params/update/_meta/ai.localix~1prompt/idempotencyKey",
    "/result/sessionId",
    "/result/_meta/ai.localix~1list/cursor",
    "/error/data/sessionId",
];

/// A session of `kind`, made and asked once, in no list: the folder it is in and its id.
fn asked(daemon: &mut Daemon, kind: &str) -> Result<(String, Value), Failure> {
    let info = json!({ "name": "localixd-conformance", "version": "0" });
    let capabilities = json!({ "_meta": localixd_contracts::meta::advertisement() });
    daemon.request(
        "initialize",
        &json!({ "protocolVersion": 2, "capabilities": capabilities, "info": info }),
    )?;
    let cwd = crate::v1::work(daemon);
    let about = json!({ "ai.localix/kind": kind });
    let made = daemon.request(
        "session/new",
        &json!({ "cwd": cwd, "mcpServers": [], "_meta": about }),
    )?;
    ensure(made["result"]["_meta"]["ai.localix/kind"] == kind, || {
        format!("its kind: {made}")
    })?;
    let id = made["result"]["sessionId"].clone();
    crate::reopen::turn(daemon, &id, "hi")?;
    unlisted(daemon)?;
    Ok((cwd, id))
}

fn unlisted(daemon: &mut Daemon) -> Outcome {
    let listed = daemon.request("session/list", &json!({}))?;
    ensure(listed["result"]["sessions"] == json!([]), || {
        format!("in a list: {listed}")
    })
}

/// The session opened again, as its client asks for it.
fn opened(daemon: &mut Daemon, (cwd, id): &(String, Value)) -> Result<Value, Failure> {
    let again = json!({ "sessionId": id, "cwd": cwd, "mcpServers": [] });
    daemon.request("session/resume", &again)
}

pub(crate) fn session_system_asked_and_gone(daemon: &mut Daemon) -> Outcome {
    let question = asked(daemon, "system")?;
    daemon.request("session/close", &json!({ "sessionId": question.1 }))?;
    no_more(daemon, &question)
}

pub(crate) fn session_aside_asked_left_and_gone_on_with(daemon: &mut Daemon) -> Outcome {
    let dialog = asked(daemon, "aside")?;
    daemon.request("session/close", &json!({ "sessionId": dialog.1 }))?;
    let again = opened(daemon, &dialog)?;
    ensure(
        again["result"]["_meta"]["ai.localix/kind"] == "aside",
        || format!("opened again: {again}"),
    )?;
    crate::reopen::turn(daemon, &dialog.1, "and then")?;
    unlisted(daemon)?;
    let deleted = daemon.request("session/delete", &json!({ "sessionId": dialog.1 }))?;
    ensure(deleted.get("result").is_some(), || {
        format!("not deleted: {deleted}")
    })?;
    no_more(daemon, &dialog)
}

fn no_more(daemon: &mut Daemon, session: &(String, Value)) -> Outcome {
    let gone = opened(daemon, session)?;
    ensure(gone["error"]["code"] == -32002, || {
        format!("still there: {gone}")
    })
}
