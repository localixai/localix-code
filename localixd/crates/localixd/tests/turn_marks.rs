//! The turn marks the adapter list gives (`crates/registry/data/adapters.json`, D1), held to lines
//! of the shapes their agents write to their session files: a person's prompt begins a turn and a
//! tool's result or a note the agent adds does not; an answer's end, a person's interruption and
//! an aborted turn end one, each with why; a subagent's lines say nothing of the session's turn.

#![allow(
    clippy::unwrap_used,
    reason = "test code: a broken fixture is the test's failure"
)]

use localixd_contracts::meta::TurnStop;
use localixd_core::index::{Seen, TurnMarks};

fn marks_of(harness: &str) -> TurnMarks {
    let adapters = localixd_registry::adapters::built_in();
    let adapter = adapters
        .iter()
        .find(|adapter| adapter.harness == harness)
        .unwrap();
    localixd::rules::turn_marks(adapter.turns.as_ref().unwrap())
}

#[test]
fn the_first_adapters_marks_read_its_transcript_lines() {
    let marks = marks_of("claude-acp");
    let prompt = r#"{"type":"user","isSidechain":false,"message":{"role":"user","content":[{"type":"text","text":"fix it"}]}}"#;
    let plain =
        r#"{"type":"user","isSidechain":false,"message":{"role":"user","content":"fix it"}}"#;
    let result = r#"{"type":"user","isSidechain":false,"toolUseResult":{},"message":{"content":[{"type":"tool_result","content":"ok"}]}}"#;
    let note = r#"{"type":"user","isSidechain":false,"isMeta":true,"message":{"content":[{"type":"text","text":"caveat"}]}}"#;
    let sub = r#"{"type":"user","isSidechain":true,"message":{"content":[{"type":"text","text":"task"}]}}"#;
    let tool = r#"{"type":"assistant","isSidechain":false,"message":{"stop_reason":"tool_use","content":[{"type":"tool_use"}]}}"#;
    let done = r#"{"type":"assistant","isSidechain":false,"message":{"stop_reason":"end_turn","content":[{"type":"text"}]}}"#;
    let sub_done =
        r#"{"type":"assistant","isSidechain":true,"message":{"stop_reason":"end_turn"}}"#;
    let stopped = r#"{"type":"user","isSidechain":false,"message":{"content":[{"type":"text","text":"[Request interrupted by user]"}]}}"#;
    let quoted = r#"{"type":"user","isSidechain":false,"message":{"content":[{"type":"text","text":"why [Request interrupted by user]?"}]}}"#;
    assert_eq!(marks.seen(prompt), Some(Seen::Began(None)));
    assert_eq!(marks.seen(plain), Some(Seen::Began(None)));
    assert_eq!(
        marks.seen(quoted),
        Some(Seen::Began(None)),
        "only the whole line interrupts"
    );
    for nothing in [result, note, sub, tool, sub_done] {
        assert_eq!(marks.seen(nothing), None, "{nothing}");
    }
    assert_eq!(marks.seen(done), Some(Seen::Ended(TurnStop::EndTurn, None)));
    assert_eq!(
        marks.seen(stopped),
        Some(Seen::Ended(TurnStop::Cancelled, None))
    );
}

#[test]
fn the_second_adapters_marks_read_its_rollout_lines_with_its_turn_ids() {
    let marks = marks_of("codex-acp");
    let started = r#"{"type":"event_msg","payload":{"type":"task_started","turn_attribution":{"turn_id":"t1","turn_trigger":"user"}}}"#;
    let complete = r#"{"type":"event_msg","payload":{"type":"task_complete","turn_id":"t1","last_agent_message":"done"}}"#;
    let aborted = r#"{"type":"event_msg","payload":{"type":"turn_aborted","turn_id":"t2","reason":"interrupted"}}"#;
    let message = r#"{"type":"response_item","payload":{"type":"message","role":"assistant"}}"#;
    assert_eq!(marks.seen(started), Some(Seen::Began(Some("t1".into()))));
    assert_eq!(
        marks.seen(complete),
        Some(Seen::Ended(TurnStop::EndTurn, Some("t1".into())))
    );
    assert_eq!(
        marks.seen(aborted),
        Some(Seen::Ended(TurnStop::Cancelled, Some("t2".into())))
    );
    assert_eq!(marks.seen(message), None);
}
