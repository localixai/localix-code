//! Whether an older `serve` holds work that ending it would end, read from its own answers (no
//! I/O): a turn running or waiting in `session/list` (each row's `ai.localix/turn`), a terminal
//! whose program runs in `_ai.localix/terminals/list`. A row with no turn is a session the
//! `serve` runs no turn in; one whose turn was only seen outside the daemon (`observation`) runs
//! in a program the `serve` does not hold, so ending it ends nothing there. A `serve` says turns
//! from protocol 5 on ([`says_turns`]); before, a row without one says nothing. And the
//! `ai.localix/outdated` a kept `serve`'s `initialize` answer is carried with ([`annotated`]).

use localixd_contracts::meta::{self, MetaKey, OutdatedIdle, OutdatedMeta};
use localixd_contracts::wire::Open;
use serde_json::Value;

/// The first protocol whose `session/list` rows say their turn and whose daemon lists terminals.
const TURNS_FROM: u64 = 5;

/// What one list answer says.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Said {
    /// Nothing there runs.
    Idle,
    /// Something there runs.
    Busy,
    /// It did not say (an error, or no list).
    Unsaid,
}

impl Said {
    /// Two answers together: busy wins, then unsaid.
    #[must_use]
    pub const fn and(self, other: Self) -> Self {
        match (self, other) {
            (Self::Busy, _) | (_, Self::Busy) => Self::Busy,
            (Self::Unsaid, _) | (_, Self::Unsaid) => Self::Unsaid,
            (Self::Idle, Self::Idle) => Self::Idle,
        }
    }

    /// As `ai.localix/outdated` says it.
    #[must_use]
    pub const fn idle(self) -> OutdatedIdle {
        match self {
            Self::Idle => OutdatedIdle::Yes,
            Self::Busy => OutdatedIdle::No,
            Self::Unsaid => OutdatedIdle::Unknown,
        }
    }
}

/// Whether the `serve` that gave this `initialize` answer says turns in its list.
#[must_use]
pub fn says_turns(answer: &Value) -> bool {
    answer
        .pointer("/result/_meta/ai.localix~1daemon/protocol")
        .and_then(Value::as_u64)
        .is_some_and(|protocol| protocol >= TURNS_FROM)
}

/// What a page of `session/list` says, and the cursor of the next page.
#[must_use]
pub fn sessions(answer: &Value) -> (Said, Option<String>) {
    let Some(rows) = answer.pointer("/result/sessions").and_then(Value::as_array) else {
        return (Said::Unsaid, None);
    };
    let busy = rows.iter().any(|row| {
        let Some(turn) = row.pointer("/_meta/ai.localix~1turn") else {
            return false;
        };
        let outside = turn.get("source").and_then(Value::as_str) == Some("observation");
        !outside && turn.get("state").and_then(Value::as_str) != Some("idle")
    });
    let next = answer
        .pointer("/result/nextCursor")
        .and_then(Value::as_str)
        .map(str::to_owned);
    (if busy { Said::Busy } else { Said::Idle }, next)
}

/// What `_ai.localix/terminals/list` says: busy while a terminal's program has not ended.
#[must_use]
pub fn terminals(answer: &Value) -> Said {
    let Some(terminals) = answer
        .pointer("/result/terminals")
        .and_then(Value::as_array)
    else {
        return Said::Unsaid;
    };
    if terminals
        .iter()
        .any(|terminal| terminal.get("exited").is_none())
    {
        Said::Busy
    } else {
        Said::Idle
    }
}

/// The `initialize` answer `line` with `ai.localix/outdated` on its result's `_meta`; as it was
/// when it is no result.
#[must_use]
pub fn annotated(line: &str, idle: OutdatedIdle) -> String {
    let Ok(mut answer) = serde_json::from_str::<Value>(line) else {
        return line.to_owned();
    };
    let Some(result) = answer.get_mut("result").and_then(Value::as_object_mut) else {
        return line.to_owned();
    };
    let serve_version = result
        .get("_meta")
        .and_then(|meta| meta.get(meta::DAEMON))
        .and_then(|daemon| daemon.get("version"))
        .and_then(Value::as_str)
        .map(str::to_owned);
    let outdated = OutdatedMeta {
        serve_version,
        acp_version: env!("CARGO_PKG_VERSION").to_owned(),
        idle: Open::Known(idle),
    };
    let Ok(outdated) = serde_json::to_value(&outdated) else {
        return line.to_owned();
    };
    let meta = result
        .entry("_meta")
        .or_insert_with(|| Value::Object(serde_json::Map::new()));
    if let Some(meta) = meta.as_object_mut() {
        meta.insert(MetaKey::Outdated.as_str().to_owned(), outdated);
    }
    answer.to_string()
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn page(turns: &[Value]) -> Value {
        let rows: Vec<Value> = turns
            .iter()
            .map(|turn| json!({ "sessionId": "s", "_meta": { "ai.localix/turn": turn } }))
            .collect();
        json!({ "id": 1, "result": { "sessions": rows } })
    }

    #[test]
    fn a_turn_running_waiting_or_unknown_is_busy_and_one_seen_outside_is_not() {
        for state in ["running", "waiting", "unknown", "later"] {
            let said = sessions(&page(&[
                json!({ "state": "idle" }),
                json!({ "state": state }),
            ]));
            assert_eq!(said.0, Said::Busy, "{state}");
        }
        let outside = json!({ "state": "running", "source": "observation" });
        assert_eq!(sessions(&page(&[outside])).0, Said::Idle);
        let none = json!({ "id": 1, "result": { "sessions": [{ "sessionId": "s" }] } });
        assert_eq!(
            sessions(&none).0,
            Said::Idle,
            "a session with no turn known"
        );
        let error = json!({ "id": 1, "error": { "code": -32601, "message": "no" } });
        assert_eq!(sessions(&error), (Said::Unsaid, None));
        let more = json!({ "id": 1, "result": { "sessions": [], "nextCursor": "c" } });
        assert_eq!(sessions(&more), (Said::Idle, Some("c".to_owned())));
    }

    #[test]
    fn a_terminal_whose_program_runs_is_busy() {
        let open = json!({ "result": { "terminals": [{ "terminalId": "t" }] } });
        assert_eq!(terminals(&open), Said::Busy);
        let ended = json!({ "result": { "terminals": [{ "terminalId": "t", "exited": {} }] } });
        assert_eq!(terminals(&ended), Said::Idle);
        assert_eq!(terminals(&json!({ "error": {} })), Said::Unsaid);
    }

    #[test]
    fn busy_wins_then_unsaid() {
        assert_eq!(Said::Idle.and(Said::Busy), Said::Busy);
        assert_eq!(Said::Unsaid.and(Said::Busy), Said::Busy);
        assert_eq!(Said::Idle.and(Said::Unsaid), Said::Unsaid);
        assert_eq!(Said::Idle.and(Said::Idle), Said::Idle);
    }

    #[test]
    fn the_kept_answer_says_it_is_outdated_and_keeps_the_rest() {
        let line = r#"{"jsonrpc":"2.0","id":0,"result":{"protocolVersion":2,"_meta":{"ai.localix/daemon":{"version":"0.7.0","protocol":5}}}}"#;
        let answer: Value = serde_json::from_str(&annotated(line, OutdatedIdle::No)).unwrap();
        let said = &answer["result"]["_meta"]["ai.localix/outdated"];
        assert_eq!(said["serveVersion"], "0.7.0");
        assert_eq!(said["acpVersion"], env!("CARGO_PKG_VERSION"));
        assert_eq!(said["idle"], "no");
        assert_eq!(
            answer["result"]["_meta"]["ai.localix/daemon"]["version"],
            "0.7.0"
        );
        assert!(says_turns(&answer));
        let bare = r#"{"jsonrpc":"2.0","id":0,"result":{"protocolVersion":2}}"#;
        let answer: Value = serde_json::from_str(&annotated(bare, OutdatedIdle::Unknown)).unwrap();
        assert!(answer["result"]["_meta"]["ai.localix/outdated"]["serveVersion"].is_null());
        assert!(!says_turns(&answer));
        let error = r#"{"jsonrpc":"2.0","id":0,"error":{"code":1,"message":"x"}}"#;
        assert_eq!(annotated(error, OutdatedIdle::No), error);
    }
}
