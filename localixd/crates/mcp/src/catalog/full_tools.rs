//! Extended MCP tool definitions (`--tools full`): consolidated interactive PTY `terminal`
//! tool (the sole visible tool linked to `ui://localix/terminal`) plus the app-only
//! `terminal_snapshot` tool used by the MCP App view.

use serde_json::json;

use crate::catalog::MAX_TIMEOUT_SECS;
use crate::catalog::core_tools::{path, plain_tool, schema};
use crate::resource::TERMINAL_APP_URI;
use crate::tool::{Effect, Tool, ToolUi};

const APP_ONLY: &[&str] = &["app"];

pub(crate) const EXTRA_INSTRUCTIONS: &str = "For interactive programs (REPLs, dev servers, SSH, \
prompts), use `terminal` (`open`, `input`, `wait`, `read`, `list`, `close`) — these PTY \
terminals stay alive in localixd, render live via the terminal UI view, and can also be viewed \
in Localix Code.";

pub(crate) fn definitions() -> Vec<Tool> {
    vec![terminal_tool(), terminal_snapshot_tool()]
}

fn with_terminal_ui(mut tool: Tool, visibility: Option<&'static [&'static str]>) -> Tool {
    tool.ui = Some(ToolUi {
        resource_uri: TERMINAL_APP_URI,
        visibility,
    });
    tool
}

fn terminal_tool() -> Tool {
    with_terminal_ui(
        plain_tool(
            "terminal",
            "Interactive PTY terminal on the user's computer",
            "Manage persistent interactive PTY terminals on the user's own computer (Mac, Linux, \
             or remote server) via Localix (visible in Localix Code and rendered via the \
             interactive terminal view). Use for interactive programs (REPLs, dev servers, SSH, \
             prompts, TUI tools). Actions: \
             `open` (start a login shell or `command`; returns `terminal_id`), \
             `input` (send literal `text` and/or a `key` with optional `ctrl: true`), \
             `wait` (wait for `settled`, `text`, `prompt`, `command_ended`, or `exited`), \
             `read` (read `history` or `screen` text), \
             `list` (list open terminals), \
             `close` (terminate and close `terminal_id`).",
            terminal_input_schema(),
            Effect::Changes,
            true,
        ),
        None,
    )
}

fn terminal_input_schema() -> serde_json::Value {
    schema(
        json!({
            "action": {
                "type": "string",
                "enum": ["open", "input", "wait", "read", "list", "close"],
                "description": "Terminal operation to perform.",
            },
            "terminal_id": {
                "type": "string",
                "description": "For `input`, `wait`, `read`, `close`: terminal id from `open` or `list`.",
            },
            "workdir": path("For `open`: working directory. Active working directory when absent."),
            "command": {
                "type": "string",
                "description": "For `open`: optional command line to run instead of the login shell.",
            },
            "cols": {
                "type": "integer",
                "minimum": 1,
                "maximum": 1000,
                "description": "For `open`: width in columns. 120 when absent.",
            },
            "rows": {
                "type": "integer",
                "minimum": 1,
                "maximum": 1000,
                "description": "For `open`: height in rows. 40 when absent.",
            },
            "text": {
                "type": "string",
                "description": "For `input`: literal text to type. For `wait`: substring to match.",
            },
            "key": {
                "type": "string",
                "description": "For `input`: optional key name to press after `text` (e.g. `Enter`, `c`).",
            },
            "ctrl": {
                "type": "boolean",
                "description": "For `input`: hold Ctrl with `key` (e.g. Ctrl+C). False when absent.",
            },
            "for": {
                "type": "string",
                "enum": ["settled", "text", "prompt", "command_ended", "exited"],
                "description": "For `wait`: condition to wait for. `settled` when absent.",
            },
            "after_input": {
                "type": "boolean",
                "description": "For `wait` (`settled`): match text appearing since last input. True when absent.",
            },
            "timeout_seconds": {
                "type": "integer",
                "minimum": 1,
                "maximum": MAX_TIMEOUT_SECS,
                "description": "For `wait`: maximum seconds to wait. 30 when absent.",
            },
            "from": {
                "type": "string",
                "enum": ["history", "screen"],
                "description": "For `read`: `history` (default) or `screen`.",
            },
            "lines": {
                "type": "integer",
                "minimum": 1,
                "maximum": 10_000,
                "description": "For `read` (`history`): maximum lines to return. 200 when absent.",
            },
        }),
        &["action"],
    )
}

fn terminal_snapshot_tool() -> Tool {
    with_terminal_ui(
        plain_tool(
            "terminal_snapshot",
            "Read a styled terminal snapshot",
            "Return the current styled screen frame (`TerminalFrame`) of an open terminal for \
             interactive MCP App rendering.",
            schema(
                json!({
                    "terminal_id": { "type": "string", "description": "Terminal id." },
                }),
                &["terminal_id"],
            ),
            Effect::Reads,
            false,
        ),
        Some(APP_ONLY),
    )
}
