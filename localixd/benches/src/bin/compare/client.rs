//! What a client asks of a daemon in the workloads, as the product's page asks it: `initialize`,
//! a page of the list and the whole of it, a session opened from its tail or with its newest turns
//! in the answer, an older page of it, a prompt's turn to its end.

use crate::Failure;
use crate::daemon::Daemon;
use serde_json::{Value, json};
use std::path::Path;

/// The newest turns a chat opens with in the product's page, and the most bytes of them.
const PAGE: (u32, u32) = (6, 384 * 1024);

/// `initialize` in ACP v2, advertising the extension as the daemon's clients do: without it the
/// daemon sends a plain ACP client no `_ai.localix/*` notification.
pub(crate) fn initialize(daemon: &mut Daemon) -> Result<(), Failure> {
    let params = json!({
        "protocolVersion": 2,
        "info": { "name": "localixd-compare", "version": "0" },
        "capabilities": {
            "_meta": { localixd_contracts::meta::PROTOCOL: localixd_contracts::meta::LOCALIX_PROTOCOL },
        },
    });
    daemon.request("initialize", &params).map(drop)
}

/// Every session of the list, page by page, newest first: their ids.
pub(crate) fn walk(daemon: &mut Daemon) -> Result<Vec<String>, Failure> {
    let mut ids = Vec::with_capacity(16_384);
    let mut cursor: Option<String> = None;
    loop {
        let params = cursor.map_or_else(|| json!({}), |cursor| json!({ "cursor": cursor }));
        let page = daemon.request("session/list", &params)?;
        let sessions = page["sessions"]
            .as_array()
            .ok_or_else(|| Failure::new(format!("a page with no sessions: {page}")))?;
        ids.extend(
            sessions
                .iter()
                .filter_map(|session| session["sessionId"].as_str().map(str::to_owned)),
        );
        match page["nextCursor"].as_str() {
            Some(next) => cursor = Some(next.to_owned()),
            None => return Ok(ids),
        }
    }
}

/// Opens a session from its tail (the newest part of its history, within the daemon's default
/// bounds), and waits for both the answer and the replay's end.
pub(crate) fn open_tail(daemon: &mut Daemon, session: &str, cwd: &Path) -> Result<(), Failure> {
    let params = json!({
        "sessionId": session,
        "cwd": cwd.display().to_string(),
        "mcpServers": [],
        "replayFrom": { "type": "_ai.localix/tail" },
    });
    let id = daemon.send("session/resume", &params)?;
    answered_and(daemon, id, "session/resume", |message| {
        update_of(message, session) == Some("replay_complete")
    })
}

/// Opens a session as the product's page does, its newest turns in the answer or, with `after`,
/// what came since that cursor: the page (`ai.localix/page`).
pub(crate) fn open_page(
    daemon: &mut Daemon,
    session: &str,
    cwd: &Path,
    after: Option<&str>,
) -> Result<Value, Failure> {
    let (turns, bytes) = PAGE;
    let mut from = json!({ "type": "_ai.localix/page", "turns": turns, "bytes": bytes });
    if let Some(cursor) = after {
        from["after"] = cursor.into();
    }
    let params = json!({
        "sessionId": session,
        "cwd": cwd.display().to_string(),
        "mcpServers": [],
        "replayFrom": from,
    });
    let answer = daemon.request("session/resume", &params)?;
    let page = &answer["_meta"]["ai.localix/page"];
    if page["cursor"].is_string() {
        Ok(page.clone())
    } else {
        Err(Failure::new(format!("a resume with no page: {answer}")))
    }
}

/// The page of a session's history before `mark`, as a person who scrolls up reads it: the mark
/// the next one starts from, none at the history's start.
pub(crate) fn older(
    daemon: &mut Daemon,
    session: &str,
    mark: &str,
) -> Result<Option<String>, Failure> {
    let (turns, bytes) = PAGE;
    let params = json!({ "sessionId": session, "before": mark, "turns": turns, "bytes": bytes });
    let page = daemon.request("_ai.localix/session/history", &params)?;
    if page["expired"] == true {
        return Err(Failure::new("the history's mark expired"));
    }
    Ok(page["older"].as_str().map(str::to_owned))
}

/// Stops watching a session.
pub(crate) fn close(daemon: &mut Daemon, session: &str) -> Result<(), Failure> {
    daemon
        .request("session/close", &json!({ "sessionId": session }))
        .map(drop)
}

/// A new session in `cwd`: its id.
pub(crate) fn new_session(daemon: &mut Daemon, cwd: &Path) -> Result<String, Failure> {
    let params = json!({ "cwd": cwd.display().to_string(), "mcpServers": [] });
    let made = daemon.request("session/new", &params)?;
    made["sessionId"]
        .as_str()
        .map(str::to_owned)
        .ok_or_else(|| Failure::new(format!("session/new gave no id: {made}")))
}

/// Sends a prompt and waits for its turn to end: the answer and the idle `state_update`.
pub(crate) fn turn(daemon: &mut Daemon, session: &str, text: &str) -> Result<(), Failure> {
    let params = json!({ "sessionId": session, "prompt": [{ "type": "text", "text": text }] });
    let id = daemon.send("session/prompt", &params)?;
    answered_and(daemon, id, "session/prompt", |message| {
        update_of(message, session) == Some("state_update")
            && message["params"]["update"]["state"] == "idle"
    })
}

/// Waits for the answer to `id` (a result) and for one message `ended` takes, in either order.
fn answered_and(
    daemon: &mut Daemon,
    id: u64,
    method: &str,
    mut ended: impl FnMut(&Value) -> bool,
) -> Result<(), Failure> {
    let (mut answered, mut done) = (false, false);
    while !(answered && done) {
        let message = daemon
            .wait(|message| message["id"] == id || ended(message))
            .map_err(|f| f.during(method))?;
        if message["id"] == id {
            if message.get("result").is_none() {
                return Err(Failure::new(format!("{method} failed: {message}")));
            }
            answered = true;
        } else {
            done = true;
        }
    }
    Ok(())
}

/// The kind of a `session/update` of `session`, when `message` is one.
pub(crate) fn update_of<'a>(message: &'a Value, session: &str) -> Option<&'a str> {
    let params = &message["params"];
    (message["method"] == "session/update" && params["sessionId"] == session)
        .then(|| params["update"]["sessionUpdate"].as_str())
        .flatten()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_update_is_known_by_its_session_and_kind() {
        let message = json!({
            "method": "session/update",
            "params": { "sessionId": "s-1", "update": { "sessionUpdate": "replay_complete" } },
        });
        assert_eq!(update_of(&message, "s-1"), Some("replay_complete"));
        assert_eq!(update_of(&message, "s-2"), None);
        assert_eq!(update_of(&json!({ "id": 1 }), "s-1"), None);
    }
}
