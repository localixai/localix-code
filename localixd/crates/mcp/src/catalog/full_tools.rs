//! Extended MCP tool definitions (`--tools full`): persistent interactive terminals kept by
//! `localixd` and read-only git inspection tools.

use serde_json::json;

use crate::catalog::MAX_TIMEOUT_SECS;
use crate::catalog::core_tools::{path, schema};
use crate::tool::{Effect, Tool};

pub(crate) const EXTRA_INSTRUCTIONS: &str = "For long-running or interactive programs (REPLs, dev \
servers, SSH, prompts), use `terminal_open`, `terminal_input`, `terminal_wait`, `terminal_read` \
and `terminal_close` — these terminals stay alive in localixd and can also be viewed live from \
Localix Code. Use `git_status`, `git_diff` and `git_log` to inspect repositories directly.";

pub(crate) fn definitions() -> Vec<Tool> {
    let mut tools = terminal_tools();
    tools.extend(git_tools());
    tools
}

fn terminal_tools() -> Vec<Tool> {
    vec![
        terminal_open_tool(),
        terminal_input_tool(),
        terminal_wait_tool(),
        terminal_read_tool(),
        terminal_list_tool(),
        terminal_close_tool(),
    ]
}

fn terminal_open_tool() -> Tool {
    Tool {
        name: "terminal_open",
        title: "Open an interactive terminal",
        description: "Open a persistent PTY terminal managed by localixd (a login shell, or a \
            specific command). Returns `terminal_id` for `terminal_input`, `terminal_wait`, \
            `terminal_read` and `terminal_close`.",
        input_schema: schema(
            json!({
                "cwd": path("Working directory. The home directory when absent."),
                "command": { "type": "string", "description": "Optional command line to run instead of the login shell." },
                "cols": { "type": "integer", "minimum": 1, "maximum": 1000, "description": "Width in columns. 120 when absent." },
                "rows": { "type": "integer", "minimum": 1, "maximum": 1000, "description": "Height in rows. 40 when absent." },
            }),
            &[],
        ),
        effect: Effect::Changes,
        open_world: true,
    }
}

fn terminal_input_tool() -> Tool {
    Tool {
        name: "terminal_input",
        title: "Type into a terminal",
        description: "Send literal text and/or a key press (`Enter`, `Tab`, `Escape`, \
            `Backspace`, `ArrowUp`, `c` with `ctrl: true`, etc.) to an open terminal.",
        input_schema: schema(
            json!({
                "terminal_id": { "type": "string", "description": "Terminal id from `terminal_open` or `terminal_list`." },
                "text": { "type": "string", "description": "Literal text to type." },
                "key": { "type": "string", "description": "Optional key name to press after `text` (e.g. `Enter`, `c`)." },
                "ctrl": { "type": "boolean", "description": "Hold Ctrl with `key` (e.g. Ctrl+C). False when absent." },
            }),
            &["terminal_id"],
        ),
        effect: Effect::Changes,
        open_world: true,
    }
}

fn terminal_wait_tool() -> Tool {
    Tool {
        name: "terminal_wait",
        title: "Wait for a terminal",
        description: "Wait for terminal output to settle, match text, finish a command, show \
            a prompt, or exit, then return why the wait ended.",
        input_schema: schema(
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
        effect: Effect::Reads,
        open_world: false,
    }
}

fn terminal_read_tool() -> Tool {
    Tool {
        name: "terminal_read",
        title: "Read a terminal",
        description: "Read rendered text from an open terminal's screen or scrollback history.",
        input_schema: schema(
            json!({
                "terminal_id": { "type": "string", "description": "Terminal id." },
                "from": { "type": "string", "enum": ["history", "screen"], "description": "Read scrollback history + screen or screen only. `history` when absent." },
                "lines": { "type": "integer", "minimum": 1, "maximum": 10_000, "description": "Maximum trailing lines when `from` is `history`. 200 when absent." },
            }),
            &["terminal_id"],
        ),
        effect: Effect::Reads,
        open_world: false,
    }
}

fn terminal_list_tool() -> Tool {
    Tool {
        name: "terminal_list",
        title: "List open terminals",
        description: "List all open terminals on the computer with id, cwd, title, foreground \
            process and exit state.",
        input_schema: schema(json!({}), &[]),
        effect: Effect::Reads,
        open_world: false,
    }
}

fn terminal_close_tool() -> Tool {
    Tool {
        name: "terminal_close",
        title: "Close a terminal",
        description: "Close an open terminal and terminate its process group.",
        input_schema: schema(
            json!({ "terminal_id": { "type": "string", "description": "Terminal id to close." } }),
            &["terminal_id"],
        ),
        effect: Effect::Changes,
        open_world: false,
    }
}

fn git_tools() -> Vec<Tool> {
    vec![
        Tool {
            name: "git_status",
            title: "Git status",
            description: "Read the git branch, upstream ahead/behind counts, and staged, unstaged \
                and untracked files of a repository.",
            input_schema: schema(json!({ "path": path("Repository directory.") }), &["path"]),
            effect: Effect::Reads,
            open_world: false,
        },
        Tool {
            name: "git_diff",
            title: "Git diff",
            description: "Read the unified diff of working-tree changes, staged changes, or \
                commits since a base branch.",
            input_schema: schema(
                json!({
                    "path": path("Repository directory."),
                    "staged": { "type": "boolean", "description": "Show staged changes instead of working tree." },
                    "base": { "type": "string", "description": "Optional branch name to diff against (cannot be combined with `staged`)." },
                }),
                &["path"],
            ),
            effect: Effect::Reads,
            open_world: false,
        },
        Tool {
            name: "git_log",
            title: "Git log",
            description: "Read recent commits in a git repository.",
            input_schema: schema(
                json!({
                    "path": path("Repository directory."),
                    "limit": { "type": "integer", "minimum": 1, "maximum": 200, "description": "Maximum commits to return. 20 when absent." },
                }),
                &["path"],
            ),
            effect: Effect::Reads,
            open_world: false,
        },
    ]
}
