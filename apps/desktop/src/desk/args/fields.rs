//! The fields of the `window` tool that are neither a kind's nor a page's: a file's, opened in
//! an editor's tab, and what an agent says to the person in `interact`.

use serde_json::{Map, Value, json};

/// `interact`'s fields of what an agent says: its ask of the person, and its session's id.
pub(super) fn said() -> Map<String, Value> {
    let ask = json!({"type": "string", "description": "interact, any tab: what only the person can do there \
        (sign in, a code, a decision), as one line. It waits in their Event Center until they press \
        Done, which reaches you as their note, or comment; one a tab, a new one replaces it, \
        `\"\"` takes it back. Never for news or progress: the Event Center is for what wants them."});
    let session = crate::desk::restore::agent_resume::session_field();
    Map::from_iter([("ask".into(), ask), ("session".into(), session)])
}

/// The fields of opening a file in an editor's tab.
pub(super) fn file() -> Map<String, Value> {
    let mut p = Map::new();
    let mut put = |name: &str, value: Value| {
        p.insert(name.to_string(), value);
    };
    put(
        "path",
        json!({"type": "string", "description": "file: a text file of the project (UTF-8, up to 2 MB) to open in an editor, relative to the caller's directory; a file has one tab, shown when opened again."}),
    );
    put(
        "line",
        json!({"type": "integer", "description": "file, open: the line to show the person."}),
    );
    p
}
