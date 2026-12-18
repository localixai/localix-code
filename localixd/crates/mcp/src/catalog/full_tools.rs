//! Extended MCP tool definitions (`--tools full`): persistent interactive terminals kept by
//! `localixd`, linked to the `ui://localix/terminal` MCP App view.

use serde_json::json;

use crate::catalog::MAX_TIMEOUT_SECS;
use crate::catalog::core_tools::{path, plain_tool, schema};
use crate::resource::TERMINAL_APP_URI;
use crate::tool::{Effect, Tool, ToolUi};

const APP_ONLY: &[&str] = &["app"];

pub(crate) const EXTRA_INSTRUCTIONS: &str = "For long-running or interactive programs (REPLs, dev \
servers, SSH, prompts), use `terminal_open`, `terminal_input`, `terminal_wait`, `terminal_read` \
and `terminal_close` — these terminals stay alive in localixd and can also be viewed live from \
Localix Code.";

pub(crate) fn definitions() -> Vec<Tool> {
    vec![
        terminal_open_tool(),
        terminal_input_tool(),
        terminal_wait_tool(),
        terminal_read_tool(),
        terminal_snapshot_tool(),
        terminal_list_tool(),
        terminal_close_tool(),
    ]
}

fn with_terminal_ui(mut tool: Tool, visibility: Option<&'static [&'static str]>) -> Tool {
    tool.ui = Some(ToolUi {
        resource_uri: TERMINAL_APP_URI,
        visibility,
    });
    tool
}

fn terminal_open_tool() -> Tool {
    with_terminal_ui(
        plain_tool(
            "terminal_open",
            "Open an interactive terminal",
            "Open a persistent PTY terminal managed by localixd (a login shell, or a specific \
             command). Returns `terminal_id` for `terminal_input`, `terminal_wait`, \
             `terminal_read` and `terminal_close`.",
            schema(
                json!({
                    "cwd": path("Working directory. Active working directory when absent."),
                    "command": { "type": "string", "description": "Optional command line to run instead of the login shell." },
                    "cols": { "type": "integer", "minimum": 1, "maximum": 1000, "description": "Width in columns. 120 when absent." },
                    "rows": { "type": "integer", "minimum": 1, "maximum": 1000, "description": "Height in rows. 40 when absent." },
                }),
                &[],
            ),
            Effect::Changes,
            true,
        ),
        None,
    )
}

fn terminal_input_tool() -> Tool {
    plain_tool(
        "terminal_input",
        "Type into a terminal",
        "Send literal text and/or a key press (`Enter`, `Tab`, `Escape`, `Backspace`, `ArrowUp`, \
         `c` with `ctrl: true`, etc.) to an open terminal.",
        schema(
            json!({
                "terminal_id": { "type": "string", "description": "Terminal id from `terminal_open` or `terminal_list`." },
                "text": { "type": "string", "description": "Literal text to type." },
                "key": { "type": "string", "description": "Optional key name to press after `text` (e.g. `Enter`, `c`)." },
                "ctrl": { "type": "boolean", "description": "Hold Ctrl with `key` (e.g. Ctrl+C). False when absent." },
            }),
            &["terminal_id"],
        ),
        Effect::Changes,
        true,
    )
}

fn terminal_wait_tool() -> Tool {
    plain_tool(
        "terminal_wait",
        "Wait for a terminal",
        "Wait for terminal output to settle, match text, finish a command, show a prompt, or exit, \
         then return why the wait ended.",
        schema(
            json!({
                "terminal_id": { "type": "string", "description": "Terminal id." },
                "for": {
                    "type": "string",
                    "enum": ["settled", "text", "prompt", "command_ended", "exited"],
                    "description": "Condition to wait for. `settled` when absent.",
                },
                "text": { "type": "string", "description": "Substring to match (required for `text`, optional for `settled`)." },
                "after_input": { "type": "boolean", "description": "For `settled`: match text appearing since last input. True when absent." },
                "timeout_seconds": { "type": "integer", "minimum": 1, "maximum": MAX_TIMEOUT_SECS, "description": "Maximum seconds to wait. 30 when absent." },
            }),
            &["terminal_id"],
        ),
        Effect::Reads,
        false,
    )
}

fn terminal_read_tool() -> Tool {
    with_terminal_ui(
        plain_tool(
            "terminal_read",
            "Read a terminal",
            "Read rendered text from an open terminal's screen or scrollback history.",
            schema(
                json!({
                    "terminal_id": { "type": "string", "description": "Terminal id." },
                    "from": { "type": "string", "enum": ["history", "screen"], "description": "Read scrollback history + screen or screen only. `history` when absent." },
                    "lines": { "type": "integer", "minimum": 1, "maximum": 10_000, "description": "Maximum trailing lines when `from` is `history`. 200 when absent." },
                }),
                &["terminal_id"],
            ),
            Effect::Reads,
            false,
        ),
        None,
    )
}

fn terminal_snapshot_tool() -> Tool {
    with_terminal_ui(
        plain_tool(
            "terminal_snapshot",
            "Read styled terminal frame",
            "Read the styled screen snapshot (`TerminalFrame`) of an open terminal for the MCP App view.",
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

fn terminal_list_tool() -> Tool {
    with_terminal_ui(
        plain_tool(
            "terminal_list",
            "List open terminals",
            "List all open terminals on the computer with id, cwd, title, foreground process and \
             exit state.",
            schema(json!({}), &[]),
            Effect::Reads,
            false,
        ),
        None,
    )
}

fn terminal_close_tool() -> Tool {
    plain_tool(
        "terminal_close",
        "Close a terminal",
        "Close an open terminal and terminate its process group.",
        schema(
            json!({
                "terminal_id": { "type": "string", "description": "Terminal id to close." },
            }),
            &["terminal_id"],
        ),
        Effect::Changes,
        false,
    )
}
