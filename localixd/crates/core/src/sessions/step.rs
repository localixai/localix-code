//! One step of a session whole (`_ai.localix/session/step`, LXD-055): the updates of a tool call
//! and of the terminals it shows, from memory, for a step a light page gave without its heavy
//! parts. A part the daemon keeps no more (`stream.rs`, past its bounds) is still marked so.

use localixd_contracts::ext::sessions::SessionStepParams;
use localixd_contracts::json::Json;
use serde::Serialize;
use serde_json::Value;
use serde_json::value::RawValue;

use super::Sessions;
use super::kinds::Kind;
use super::note::Note;
use super::stream::Stream;
use crate::World;
use crate::machine::Caller;

#[derive(Serialize)]
struct Whole<'a> {
    updates: Vec<&'a RawValue>,
}

/// The step's updates `stream` keeps, oldest first.
pub(super) fn step(stream: &Stream, call: &str) -> Json {
    let calls = named("toolCallId", call);
    let terminals: Vec<String> = (stream.kept_notes())
        .filter(|note| of_call(note, &calls))
        .flat_map(terminals_of)
        .map(|terminal| named("terminalId", &terminal))
        .collect();
    let its = |note: &&Note| {
        of_call(note, &calls)
            || (matches!(note.kind(), Kind::Terminal | Kind::TerminalChunk)
                && terminals
                    .iter()
                    .any(|name| note.json().as_str().contains(name.as_str())))
    };
    let updates = (stream.kept_notes())
        .filter(its)
        .filter_map(Note::update)
        .collect();
    Json::of(&Whole { updates }).unwrap_or_else(|_never| Value::Null.into())
}

/// A field as an update's text has it.
fn named(key: &str, id: &str) -> String {
    format!("\"{key}\":{}", Value::from(id))
}

fn of_call(note: &Note, calls: &str) -> bool {
    matches!(note.kind(), Kind::ToolCall | Kind::ToolCallChunk)
        && note.json().as_str().contains(calls)
}

/// The terminals an update of a tool call shows.
fn terminals_of(note: &Note) -> Vec<String> {
    let note = note.json().value();
    let parts = note["update"]["content"].as_array();
    (parts.into_iter().flatten())
        .filter_map(|part| part["terminalId"].as_str().map(str::to_owned))
        .collect()
}

impl Sessions {
    /// `_ai.localix/session/step`: a step whole, from memory.
    pub(super) fn step(&self, world: &mut World, from: Caller, request: &SessionStepParams) {
        let whole = (self.streams.get(&request.session_id)).map_or_else(
            || serde_json::json!({ "updates": [] }).into(),
            |stream| step(stream, &request.tool_call_id),
        );
        world.answer_written(from.conn, from.req, Ok(whole));
    }
}
