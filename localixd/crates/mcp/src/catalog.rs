//! The compact computer tools catalog (`workspace`, `bash`, `apply_patch`, `jobs`, plus
//! `terminal` and app-only `terminal_snapshot` in `ToolSet::Full`): definitions as `tools/list`
//! exposes them, strict argument parsing into typed [`Invocation`] values, and model instructions.

mod arguments;
mod core_tools;
mod full_tools;
mod parse;
mod schemas;

use serde_json::{Value, json};

use crate::tool::Tool;

pub use parse::invocation;

/// The longest a `bash` command waits before moving to background (or timing out for `sleep`), in seconds.
pub const DEFAULT_TIMEOUT_SECS: u64 = 120;
/// The longest a `bash`, `jobs`, or `terminal` wait may block, in seconds.
pub const MAX_TIMEOUT_SECS: u64 = 600;
/// Default interval between `jobs(action="monitor")` checks, in seconds.
pub const DEFAULT_MONITOR_EVERY_SECS: u64 = 10;
/// Maximum interval between `jobs(action="monitor")` checks, in seconds.
pub const MAX_MONITOR_EVERY_SECS: u64 = 300;
/// Default timeout for `jobs(action="monitor")`, in seconds.
pub const DEFAULT_MONITOR_TIMEOUT_SECS: u64 = 300;
/// Default terminal width in cells for interactive terminals.
pub const DEFAULT_COLS: u64 = 120;
/// Default terminal height in cells for interactive terminals.
pub const DEFAULT_ROWS: u64 = 40;
/// Default history lines read by `jobs(action="read")` and `terminal(action="read")`.
pub const DEFAULT_TERMINAL_LINES: u64 = 200;

/// Which set of tools the MCP server exposes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ToolSet {
    /// Compact core tools (`workspace`, `bash`, `apply_patch`, `jobs`).
    Core,
    /// Core tools plus interactive PTY `terminal` (with MCP App `ui://localix/terminal`) and
    /// app-only `terminal_snapshot`.
    Full,
}

/// What a `terminal(action="wait")` call waits for.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum WaitKind {
    /// Wait for the terminal output to settle (or for `text` to appear).
    Settled {
        /// Optional substring to wait for.
        text: Option<String>,
        /// Count matches since the last input rather than the start of the wait.
        after_input: bool,
    },
    /// Wait for a specific substring on screen.
    Text(String),
    /// Wait for the shell's next prompt.
    Prompt,
    /// Wait for the shell's current command to end.
    CommandEnded,
    /// Wait for the terminal's program to exit.
    Exited,
}

/// A parsed tool invocation paired with its optional target computer name or device id.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RoutedInvocation {
    /// Target computer name or device id (`None` means the active computer).
    pub computer: Option<String>,
    /// The parsed tool invocation.
    pub invocation: Invocation,
}

/// What a call asks a computer to do.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Invocation {
    /// List this computer and the account's other connected computers.
    WorkspaceComputers,
    /// List pinned and recent projects known to `localixd`.
    WorkspaceProjects,
    /// Switch active computer/project/working directory and return orientation + instructions.
    WorkspaceUse {
        /// Optional project name or path from `workspace(action="projects")`.
        project: Option<String>,
        /// Optional directory path (absolute, `~`, or relative to current/project cwd).
        path: Option<String>,
    },
    /// Describe the computer and its active working directory.
    WorkspaceInfo,
    /// Run a non-interactive shell command (foreground or background).
    Bash {
        /// The command line.
        command: String,
        /// The working directory; the active working directory when absent.
        workdir: Option<String>,
        /// Maximum seconds to wait before moving to background (or terminating `sleep`).
        timeout_secs: u64,
        /// Start in the background immediately and return a `job_id`.
        run_in_background: bool,
        /// Optional human-readable label for a background job.
        description: Option<String>,
    },
    /// Apply a multi-file patch (`*** Begin Patch` … `*** End Patch`).
    ApplyPatch {
        /// Patch document text.
        patch: String,
    },
    /// List background jobs / open processes on the target computer.
    JobsList,
    /// Read recent output and status of a background job.
    JobsRead {
        /// Job id returned by `bash` or `jobs(action="list")`.
        job_id: String,
        /// Maximum lines to return.
        lines: u64,
    },
    /// Wait for a background job to finish and return its exit status and output.
    JobsWait {
        /// Job id.
        job_id: String,
        /// Maximum seconds to wait.
        timeout_secs: u64,
    },
    /// Terminate a background job and its process group.
    JobsStop {
        /// Job id.
        job_id: String,
    },
    /// Repeatedly run a quick check command until it exits 0 or times out.
    JobsMonitor {
        /// Check command line.
        command: String,
        /// Optional working directory.
        workdir: Option<String>,
        /// Seconds between checks.
        every_secs: u64,
        /// Total monitor timeout in seconds.
        timeout_secs: u64,
    },
    /// Open a persistent interactive terminal (`ToolSet::Full`).
    TerminalOpen {
        /// Working directory; active working directory when absent.
        workdir: Option<String>,
        /// Optional command to run instead of the login shell.
        command: Option<String>,
        /// Width in cells.
        cols: u64,
        /// Height in cells.
        rows: u64,
    },
    /// Send text and/or a key press to an interactive terminal (`ToolSet::Full`).
    TerminalInput {
        /// Terminal id.
        terminal_id: String,
        /// Literal text to type.
        text: Option<String>,
        /// Optional key code (`Enter`, `Tab`, `Escape`, `Backspace`, `ArrowUp`, etc.).
        key: Option<String>,
        /// Whether Ctrl is held with `key`.
        ctrl: bool,
    },
    /// Wait for an event in an interactive terminal (`ToolSet::Full`).
    TerminalWait {
        /// Terminal id.
        terminal_id: String,
        /// Condition to wait for.
        kind: WaitKind,
        /// Timeout in seconds.
        timeout_secs: u64,
    },
    /// Read an interactive terminal's screen or scrollback history (`ToolSet::Full`).
    TerminalRead {
        /// Terminal id.
        terminal_id: String,
        /// `true` reads scrollback history + screen, `false` reads screen only.
        history: bool,
        /// Maximum lines when reading history.
        lines: u64,
    },
    /// List open interactive terminals (`ToolSet::Full`).
    TerminalList,
    /// Close an interactive terminal (`ToolSet::Full`).
    TerminalClose {
        /// Terminal id.
        terminal_id: String,
    },
    /// Read a styled screen snapshot (`TerminalFrame`) for the MCP App view (`ToolSet::Full`).
    TerminalSnapshot {
        /// Terminal id.
        terminal_id: String,
    },
}

/// Why a tool call could not be parsed.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Refusal {
    /// The catalog has no tool of that name.
    UnknownTool,
    /// The arguments are invalid; the sentence explains why.
    BadArguments(String),
}

/// Model instructions for the given `tools` and `multi_computer` mode.
#[must_use]
pub fn instructions(tools: ToolSet, multi_computer: bool) -> String {
    let mut text = String::from(core_tools::BASE_INSTRUCTIONS);
    if multi_computer {
        text.push(' ');
        text.push_str(core_tools::MULTI_INSTRUCTIONS);
    }
    match tools {
        ToolSet::Core => {}
        ToolSet::Full => {
            text.push(' ');
            text.push_str(full_tools::EXTRA_INSTRUCTIONS);
        }
    }
    text
}

/// Every tool definition in the order `tools/list` returns them.
#[must_use]
pub fn definitions(tools: ToolSet, multi_computer: bool) -> Vec<Tool> {
    let map_computer = |tool: Tool| {
        if multi_computer {
            with_computer(tool)
        } else {
            tool
        }
    };
    let mut list: Vec<Tool> = core_tools::definitions(multi_computer)
        .into_iter()
        .map(map_computer)
        .collect();
    match tools {
        ToolSet::Core => {}
        ToolSet::Full => {
            list.extend(full_tools::definitions().into_iter().map(map_computer));
        }
    }
    list
}

fn with_computer(mut tool: Tool) -> Tool {
    let property = json!({
        "type": "string",
        "description": "Target computer name or device id from `workspace(action=\"computers\")`. Omit to use the active computer.",
    });
    if let Some(properties) = tool
        .input_schema
        .get_mut("properties")
        .and_then(Value::as_object_mut)
    {
        properties.insert("computer".to_owned(), property);
    }
    tool
}
