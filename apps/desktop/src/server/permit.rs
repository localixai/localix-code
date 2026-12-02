//! `permission/ask`: a permission a coding agent in one of the window's terminals asks for
//! (Claude Code's `PermissionRequest` hook, through `llxcode hook permission`), held until it
//! is answered. The desk holds it (`desk/permits.rs`) and lets it go as the person answers in the
//! Event Center, the program in the terminal goes on, the terminal goes, or this connection
//! drops; the answer is then the person's choice, or `undecided`. Only a process that runs in the
//! terminal it names is held (its lineage, the connection's peer): any other is `undecided` at once.
//! Nothing here waits on a timer: the request is a thread of its own, blocked on the desk's answer.

use std::sync::atomic::Ordering;

use serde_json::{Value, json};

use super::Shared;
use super::conn::Conn;
use super::idem::Outcome;
use crate::desk::{Choice, Permission};
use crate::wire::{RpcError, code};

/// The request held until it is answered: `{"choice": "allow" | "always" | "deny" | "undecided"}`.
pub(super) fn ask(shared: &Shared, conn: &Conn, params: &Value) -> Outcome {
    let text = |name: &str| {
        (params.get(name).and_then(Value::as_str))
            .filter(|text| !text.is_empty())
            .map(str::to_string)
    };
    let (Some(pane), Some(tool)) = (text("pane"), text("tool")) else {
        let why = "`pane` (the terminal, `t3`) and `tool` are strings";
        return Outcome::failed(RpcError::new(code::BAD_PARAMS, why));
    };
    let permission = Permission {
        pane,
        tool,
        input: params.get("input").cloned().unwrap_or_else(|| json!({})),
        always: params.get("always").and_then(Value::as_bool) == Some(true),
        by: conn.id,
        from: conn.peer,
    };
    let choice = shared.desk.ask_permission(&permission).and_then(|answer| {
        // The connection may have dropped before the request was held: what it asked goes now.
        if conn.gone.load(Ordering::SeqCst) {
            shared.desk.connection_gone(conn.id);
        }
        answer.recv().ok()
    });
    Outcome {
        result: Ok(json!({"choice": choice.map_or("undecided", Choice::name)})),
        blob: None,
    }
}

/// Its params, as JSON Schema.
pub(super) fn params() -> Value {
    json!({
        "type": "object",
        "properties": {
            "pane": {"type": "string", "description": "The terminal the agent runs in, as its `LLXCODE_PANE` names it (`t3`)."},
            "tool": {"type": "string", "description": "The tool the agent asks to use, as it names it (`Bash`)."},
            "input": {"type": "object", "description": "The tool's input, as the agent gives it: what the person is shown is read from it."},
            "always": {"type": "boolean", "description": "The agent offers a rule that allows this from now on: the person may choose Always."},
        },
        "required": ["pane", "tool"],
    })
}
