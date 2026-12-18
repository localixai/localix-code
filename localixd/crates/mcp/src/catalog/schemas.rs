//! JSON Schema (2020-12) `outputSchema` definitions for tools returning `structuredContent`.

use serde_json::{Value, json};

/// `outputSchema` for the `shell` tool.
pub(crate) fn shell_output() -> Value {
    json!({
        "type": "object",
        "properties": {
            "kind": { "const": "shell" },
            "command": { "type": "string" },
            "directory": { "type": "string" },
            "computer": { "type": ["string", "null"] },
            "exit_code": { "type": ["integer", "null"] },
            "timed_out": { "type": "boolean" },
            "elapsed_ms": { "type": "integer", "minimum": 0 },
            "total_lines": { "type": "integer", "minimum": 0 },
            "truncated": { "type": "boolean" },
            "output": { "type": "string" },
        },
        "required": [
            "kind",
            "command",
            "directory",
            "timed_out",
            "elapsed_ms",
            "total_lines",
            "truncated",
            "output",
        ],
    })
}

/// `outputSchema` for the `system_info` tool.
pub(crate) fn system_info_output() -> Value {
    json!({
        "type": "object",
        "properties": {
            "name": { "type": "string" },
            "hostname": { "type": "string" },
            "os": { "type": "string" },
            "os_name": { "type": ["string", "null"] },
            "kernel": { "type": "string" },
            "arch": { "type": "string" },
            "cpus": { "type": "integer", "minimum": 0 },
            "memory_mib": { "type": "integer", "minimum": 0 },
            "home": { "type": ["string", "null"] },
            "active_cwd": { "type": ["string", "null"] },
            "localixd": { "type": "string" },
        },
        "required": ["name", "hostname", "os", "kernel", "arch", "cpus", "memory_mib", "localixd"],
    })
}
