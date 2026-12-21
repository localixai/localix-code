//! Opening a session with its history in the answer (docs/protocol.md "Opening a session again",
//! the `_ai.localix/page` row, TERM-161): `replayFrom: { type: '_ai.localix/page', turns?,
//! bytes?, after? }` is answered with `ai.localix/page` on the `session/resume` result, the newest
//! part of the history or what came after the cursor; no history comes as `session/update` and no
//! `replay_complete`, so the client folds one answer and every update after it is live.

use localixd_conformance::{Daemon, Outcome, ensure};
use serde_json::{Value, json};

/// What of these cases' traces is noise and what is an id or a temporary folder, renamed by first
/// appearance; `None` for the cases of other files.
pub(crate) fn shape(case: &str) -> Option<(&'static [&'static str], &'static [&'static str])> {
    match case {
        "session_open_as_page" | "session_page_after_cursor" => Some((NOISE, IDS)),
        _ => None,
    }
}

/// The moments of a session and its updates, and the stream's places.
const NOISE: &[&str] = &[
    "/params/_meta/ai.localix~1at",
    "/params/session/updatedAt",
    "/params/session/_meta/ai.localix~1times",
    "/params/session/_meta/ai.localix~1turn/since",
    "/params/session/_meta/ai.localix~1turn/turnId",
    "/params/update/_meta/ai.localix~1turn/turnId",
    "/params/update/_meta/ai.localix~1turn/since",
    "/params/_meta/ai.localix~1turn/turnId",
    "/params/_meta/ai.localix~1prompt",
    "/params/update/_meta/ai.localix~1prompt",
    "/params/update/messageId",
    "/params/replayFrom/after",
    "/params/cursor",
    "/params/_meta/ai.localix~1cursor",
    "/params/update/_meta/ai.localix~1place",
    "/result/_meta/ai.localix~1page",
    "/result/stopReason",
    "/result/messageId",
    "/result/userMessageId",
];

/// The session's ids and its folder.
const IDS: &[&str] = &[
    "/params/cwd",
    "/params/sessionId",
    "/params/session/cwd",
    "/params/session/sessionId",
    "/result/sessionId",
];

fn begin(daemon: &mut Daemon) -> Result<(Value, String), localixd_conformance::Failure> {
    let info = json!({ "name": "localixd-conformance", "version": "0" });
    let params = json!({ "protocolVersion": 2, "capabilities": { "_meta": localixd_contracts::meta::advertisement() }, "info": info });
    daemon.request("initialize", &params)?;
    let cwd = daemon.home().work().display().to_string();
    let made = daemon.request("session/new", &json!({ "cwd": cwd, "mcpServers": [] }))?;
    Ok((made["result"]["sessionId"].clone(), cwd))
}

fn say(daemon: &mut Daemon, id: &Value, text: &str) -> Outcome {
    let prompt =
        json!({ "sessionId": id, "prompt": [{ "type": "text", "text": format!("say {text}") }] });
    let answer = daemon.request("session/prompt", &prompt)?;
    ensure(answer.get("result").is_some(), || {
        format!("not said: {answer}")
    })
}

fn open_page(
    daemon: &mut Daemon,
    id: &Value,
    cwd: &str,
    from: &Value,
) -> Result<Value, localixd_conformance::Failure> {
    let resume = json!({ "sessionId": id, "cwd": cwd, "mcpServers": [], "replayFrom": from });
    let opened = daemon.request("session/resume", &resume)?;
    let page = opened["result"]["_meta"]["ai.localix/page"].clone();
    ensure(page.is_object(), || format!("no page: {opened}"))?;
    Ok(page)
}

/// The words of the agent's messages in a page, in order: whole messages as a replay gives them,
/// or chunks as a live turn does.
fn said(page: &Value) -> Vec<String> {
    let text = |note: &Value| -> Option<String> {
        let update = &note["update"];
        match update["sessionUpdate"].as_str()? {
            "agent_message_chunk" => update["content"]["text"].as_str().map(str::to_owned),
            "agent_message" => update["content"][0]["text"].as_str().map(str::to_owned),
            _ => None,
        }
    };
    page["updates"].as_array().map_or_else(Vec::new, |updates| {
        updates.iter().filter_map(text).collect()
    })
}

/// How many `session/update`s of history the daemon sent as updates so far.
fn history_updates(daemon: &Daemon) -> usize {
    daemon
        .trace()
        .lines(&[], &[])
        .lines()
        .filter_map(|line| serde_json::from_str::<Value>(line).ok())
        .filter(|line| line["msg"]["method"] == "session/update")
        .filter(|line| line["msg"]["params"]["update"]["sessionUpdate"] == "replay_complete")
        .count()
}

/// A session of three turns, closed, opened as a page of its newest turn: the answer holds that
/// turn alone, newest, with a cursor and a mark of the older history; no `replay_complete`.
pub(crate) fn session_open_as_page(daemon: &mut Daemon) -> Outcome {
    let (id, cwd) = begin(daemon)?;
    for text in ["one", "two", "three"] {
        say(daemon, &id, text)?;
    }
    daemon.request("session/close", &json!({ "sessionId": id }))?;
    let page = open_page(
        daemon,
        &id,
        &cwd,
        &json!({ "type": "_ai.localix/page", "turns": 1 }),
    )?;
    ensure(page["from"] == "newest", || format!("from: {page}"))?;
    ensure(said(&page) == ["three"], || {
        format!("said: {:?}", said(&page))
    })?;
    ensure(page["cursor"].is_string(), || format!("no cursor: {page}"))?;
    ensure(
        page["older"].is_string() && page["complete"] == true,
        || format!("history: {page}"),
    )?;
    ensure(history_updates(daemon) == 0, || {
        "a replay_complete was sent".to_owned()
    })
}

/// A session opened as a page, a turn said in it, then opened again after the page's cursor: the
/// answer holds what came after, `after`, and nothing of before.
pub(crate) fn session_page_after_cursor(daemon: &mut Daemon) -> Outcome {
    let (id, cwd) = begin(daemon)?;
    say(daemon, &id, "one")?;
    let first = open_page(
        daemon,
        &id,
        &cwd,
        &json!({ "type": "_ai.localix/page", "turns": 1 }),
    )?;
    say(daemon, &id, "two")?;
    let from = json!({ "type": "_ai.localix/page", "turns": 1, "after": first["cursor"] });
    let page = open_page(daemon, &id, &cwd, &from)?;
    ensure(page["from"] == "after", || format!("from: {page}"))?;
    ensure(said(&page) == ["two"], || {
        format!("said: {:?}", said(&page))
    })?;
    ensure(history_updates(daemon) == 0, || {
        "a replay_complete was sent".to_owned()
    })
}
