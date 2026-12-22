//! JSON Schema (2020-12) `outputSchema` definitions for tools returning `structuredContent`.
//! Uses `anyOf` branches for nullable fields for maximum schema portability across clients.

use serde_json::{Value, json};

fn nullable(kind: &str) -> Value {
    json!({
        "anyOf": [
            { "type": kind },
            { "type": "null" },
        ]
    })
}

/// `outputSchema` for the `bash` tool.
pub(crate) fn bash_output() -> Value {
    json!({
        "type": "object",
        "properties": {
            "kind": { "const": "bash" },
            "command": { "type": "string" },
            "directory": { "type": "string" },
            "computer": nullable("string"),
            "status": { "type": "string", "enum": ["exited", "signalled", "running", "timed_out"] },
            "exit_code": nullable("integer"),
            "job_id": nullable("string"),
            "elapsed_ms": { "type": "integer", "minimum": 0 },
            "total_lines": { "type": "integer", "minimum": 0 },
            "truncated": { "type": "boolean" },
            "output": { "type": "string" },
        },
        "required": [
            "kind",
            "command",
            "directory",
            "status",
            "elapsed_ms",
            "total_lines",
            "truncated",
            "output",
        ],
    })
}
