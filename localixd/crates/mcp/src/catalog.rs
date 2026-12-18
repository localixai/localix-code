//! The computer tools catalog: definitions as `tools/list` exposes them, strict argument parsing
//! into typed [`Invocation`] values, and model instructions.

mod arguments;
mod core_tools;
mod full_tools;
mod parse;

use serde_json::{Value, json};

use crate::tool::Tool;

pub use parse::invocation;

/// The longest a shell command runs when the call does not specify a timeout, in seconds.
pub const DEFAULT_TIMEOUT_SECS: u64 = 120;
/// The longest a shell command or terminal wait may run, in seconds.
pub const MAX_TIMEOUT_SECS: u64 = 600;
/// The most lines `read_file` returns when the call does not specify `limit`.
pub const DEFAULT_READ_LINES: u64 = 2000;
/// Default terminal width in cells for interactive terminals.
pub const DEFAULT_COLS: u64 = 120;
/// Default terminal height in cells for interactive terminals.
pub const DEFAULT_ROWS: u64 = 40;
/// Default history lines read by `terminal_read`.
pub const DEFAULT_TERMINAL_LINES: u64 = 200;
/// Default number of commits returned by `git_log`.
pub const DEFAULT_GIT_LOG_LIMIT: u64 = 20;

/// Which set of tools the MCP server exposes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ToolSet {
    /// Essential computer tools (`list_computers`, `shell`, files, `system_info`).
    Core,
    /// Core tools plus persistent interactive terminals and read-only git tools.
    Full,
}

/// What a `terminal_wait` call waits for.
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
    /// Target computer name or device id (`None` means the default computer).
    pub computer: Option<String>,
    /// The parsed tool invocation.
    pub invocation: Invocation,
}

/// What a call asks a computer to do.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Invocation {
    /// List this computer and the account's other connected computers.
    ListComputers,
    /// Run a one-shot command in the shell.
    Shell {
        /// The command line.
        command: String,
        /// The working directory; the home directory when absent.
        cwd: Option<String>,
        /// Maximum runtime in seconds.
        timeout_secs: u64,
    },
    /// Read a UTF-8 text file, numbered in line ranges.
    ReadFile {
        /// File path.
        path: String,
        /// First 1-based line to return.
        offset: u64,
        /// Maximum number of lines to return.
        limit: u64,
    },
    /// Write a file whole, creating missing parent directories.
    WriteFile {
        /// File path.
        path: String,
        /// Whole new file content.
        content: String,
    },
    /// Replace exact text in a file.
    EditFile {
        /// File path.
        path: String,
        /// Exact text to find.
        old_text: String,
        /// Replacement text.
        new_text: String,
        /// Whether to replace every occurrence.
        replace_all: bool,
    },
    /// List entries of a directory.
    ListDirectory {
        /// Directory path.
        path: String,
    },
    /// Describe the computer.
    SystemInfo,
    /// Open a persistent interactive terminal.
    TerminalOpen {
        /// Working directory; home when absent.
        cwd: Option<String>,
        /// Optional command to run instead of the login shell.
        command: Option<String>,
        /// Width in cells.
        cols: u64,
        /// Height in cells.
        rows: u64,
    },
    /// Send text and/or a key press to a terminal.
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
    /// Wait for an event in a terminal.
    TerminalWait {
        /// Terminal id.
        terminal_id: String,
        /// Condition to wait for.
        kind: WaitKind,
        /// Timeout in seconds.
        timeout_secs: u64,
    },
    /// Read a terminal's current screen or scrollback history.
    TerminalRead {
        /// Terminal id.
        terminal_id: String,
        /// `true` reads scrollback history + screen, `false` reads screen only.
        history: bool,
        /// Maximum lines when reading history.
        lines: u64,
    },
    /// List open terminals on the computer.
    TerminalList,
    /// Close an open terminal and terminate its process group.
    TerminalClose {
        /// Terminal id.
        terminal_id: String,
    },
    /// Read git repository status.
    GitStatus {
        /// Repository folder path.
        path: String,
    },
    /// Read git unified diff patch.
    GitDiff {
        /// Repository folder path.
        path: String,
        /// Diff staged changes instead of the working tree.
        staged: bool,
        /// Optional base branch to diff commits against.
        base: Option<String>,
    },
    /// Read recent git commits.
    GitLog {
        /// Repository folder path.
        path: String,
        /// Maximum number of commits.
        limit: u64,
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
    let mut list = Vec::new();
    if multi_computer {
        list.push(core_tools::list_computers());
    }
    let map_computer = |tool: Tool| {
        if multi_computer {
            with_computer(tool)
        } else {
            tool
        }
    };
    list.extend(core_tools::definitions().into_iter().map(map_computer));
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
        "description": "Target computer name or device id from `list_computers`. Omit to use the default computer.",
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
