//! The fields of the `window` tool that are neither a kind's nor a page's nor shared by every host
//! (`contract.rs`): what an agent says to the person in `interact`.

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
