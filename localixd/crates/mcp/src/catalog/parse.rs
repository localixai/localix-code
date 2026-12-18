//! Strict parsing of MCP `tools/call` arguments into typed [`Invocation`] values.

use super::arguments::Arguments;
use super::{
    DEFAULT_COLS, DEFAULT_READ_LINES, DEFAULT_ROWS, DEFAULT_SEARCH_LIMIT, DEFAULT_TERMINAL_LINES,
    DEFAULT_TIMEOUT_SECS, Invocation, MAX_SEARCH_LIMIT, MAX_TIMEOUT_SECS, Refusal,
    RoutedInvocation, ToolSet, WaitKind,
};
use crate::tool::ToolCall;

/// Parses `call` against `tools` and `multi_computer`.
///
/// # Errors
/// Returns [`Refusal::UnknownTool`] when the tool is not in the active set, or
/// [`Refusal::BadArguments`] when any parameter is missing, mistyped or unexpected.
pub fn invocation(
    call: &ToolCall,
    tools: ToolSet,
    multi_computer: bool,
) -> Result<RoutedInvocation, Refusal> {
    let mut args = Arguments::new(&call.arguments);
    if call.name == "list_computers" {
        if !multi_computer {
            return Err(Refusal::UnknownTool);
        }
        args.finish()?;
        return Ok(RoutedInvocation {
            computer: None,
            invocation: Invocation::ListComputers,
        });
    }
    let computer = if multi_computer {
        args.optional_text("computer")?
    } else {
        None
    };
    let parsed = match parse_core(&call.name, &mut args)? {
        Some(inv) => inv,
        None if tools == ToolSet::Full => {
            parse_full(&call.name, &mut args)?.ok_or(Refusal::UnknownTool)?
        }
        None => return Err(Refusal::UnknownTool),
    };
    args.finish()?;
    Ok(RoutedInvocation {
        computer,
        invocation: parsed,
    })
}

fn parse_core(name: &str, args: &mut Arguments<'_>) -> Result<Option<Invocation>, Refusal> {
    let inv = match name {
        "list_projects" => Invocation::ListProjects,
        "use_workspace" => Invocation::UseWorkspace {
            project: args.optional_text("project")?,
            path: args.optional_text("path")?,
        },
        "search_files" => Invocation::SearchFiles {
            query: args.text("query")?,
            path: args.optional_text("path")?,
            limit: args
                .optional_count("limit", 1, MAX_SEARCH_LIMIT)?
                .unwrap_or(DEFAULT_SEARCH_LIMIT),
        },
        "list_directory" => Invocation::ListDirectory {
            path: args.optional_text("path")?,
        },
        "read_file" => Invocation::ReadFile {
            path: args.text("path")?,
            offset: args.optional_count("offset", 1, u64::MAX)?.unwrap_or(1),
            limit: args
                .optional_count("limit", 1, u64::MAX)?
                .unwrap_or(DEFAULT_READ_LINES),
        },
        "write_file" => Invocation::WriteFile {
            path: args.text("path")?,
            content: args.text("content")?,
        },
        "edit_file" => Invocation::EditFile {
            path: args.text("path")?,
            old_text: args.text("old_text")?,
            new_text: args.text("new_text")?,
            replace_all: args.optional_flag("replace_all")?.unwrap_or(false),
        },
        "shell" => Invocation::Shell {
            command: args.text("command")?,
            cwd: args.optional_text("cwd")?,
            timeout_secs: args
                .optional_count("timeout_seconds", 1, MAX_TIMEOUT_SECS)?
                .unwrap_or(DEFAULT_TIMEOUT_SECS),
        },
        "system_info" => Invocation::SystemInfo,
        _ => return Ok(None),
    };
    Ok(Some(inv))
}

fn parse_full(name: &str, args: &mut Arguments<'_>) -> Result<Option<Invocation>, Refusal> {
    let inv = match name {
        "terminal_open" => Invocation::TerminalOpen {
            cwd: args.optional_text("cwd")?,
            command: args.optional_text("command")?,
            cols: args
                .optional_count("cols", 1, 1000)?
                .unwrap_or(DEFAULT_COLS),
            rows: args
                .optional_count("rows", 1, 1000)?
                .unwrap_or(DEFAULT_ROWS),
        },
        "terminal_input" => parse_terminal_input(args)?,
        "terminal_wait" => parse_terminal_wait(args)?,
        "terminal_read" => parse_terminal_read(args)?,
        "terminal_snapshot" => Invocation::TerminalSnapshot {
            terminal_id: args.text("terminal_id")?,
        },
        "terminal_list" => Invocation::TerminalList,
        "terminal_close" => Invocation::TerminalClose {
            terminal_id: args.text("terminal_id")?,
        },
        _ => return Ok(None),
    };
    Ok(Some(inv))
}

fn parse_terminal_input(args: &mut Arguments<'_>) -> Result<Invocation, Refusal> {
    let terminal_id = args.text("terminal_id")?;
    let text = args.optional_text("text")?;
    let key = args.optional_text("key")?;
    let ctrl = args.optional_flag("ctrl")?.unwrap_or(false);
    if text.is_none() && key.is_none() {
        return Err(Refusal::BadArguments(
            "provide `text`, `key`, or both".to_owned(),
        ));
    }
    Ok(Invocation::TerminalInput {
        terminal_id,
        text,
        key,
        ctrl,
    })
}

fn parse_terminal_wait(args: &mut Arguments<'_>) -> Result<Invocation, Refusal> {
    let terminal_id = args.text("terminal_id")?;
    let mode = args.optional_text("for")?;
    let text = args.optional_text("text")?;
    let after_input = args.optional_flag("after_input")?.unwrap_or(true);
    let timeout_secs = args
        .optional_count("timeout_seconds", 1, MAX_TIMEOUT_SECS)?
        .unwrap_or(30);
    let kind = match mode.as_deref().unwrap_or("settled") {
        "settled" => WaitKind::Settled { text, after_input },
        "text" => {
            let needle = text.ok_or_else(|| {
                Refusal::BadArguments("`text` is required when `for` is \"text\"".to_owned())
            })?;
            WaitKind::Text(needle)
        }
        "prompt" => WaitKind::Prompt,
        "command_ended" => WaitKind::CommandEnded,
        "exited" => WaitKind::Exited,
        other => {
            return Err(Refusal::BadArguments(format!(
                "`for` must be one of settled, text, prompt, command_ended, exited (got `{other}`)"
            )));
        }
    };
    Ok(Invocation::TerminalWait {
        terminal_id,
        kind,
        timeout_secs,
    })
}

fn parse_terminal_read(args: &mut Arguments<'_>) -> Result<Invocation, Refusal> {
    let terminal_id = args.text("terminal_id")?;
    let from = args.optional_text("from")?;
    let history = match from.as_deref().unwrap_or("history") {
        "history" => true,
        "screen" => false,
        other => {
            return Err(Refusal::BadArguments(format!(
                "`from` must be \"history\" or \"screen\" (got `{other}`)"
            )));
        }
    };
    let lines = args
        .optional_count("lines", 1, 10_000)?
        .unwrap_or(DEFAULT_TERMINAL_LINES);
    Ok(Invocation::TerminalRead {
        terminal_id,
        history,
        lines,
    })
}

#[cfg(test)]
#[allow(clippy::unwrap_used, reason = "test code")]
mod tests {
    use serde_json::{Map, json};

    use super::*;

    #[test]
    fn parses_core_workspace_and_full_and_rejects_removed_git_tools() {
        let routed = invocation(
            &ToolCall {
                name: "use_workspace".to_owned(),
                arguments: serde_json::from_value(
                    json!({"computer": "vps", "project": "api", "path": "crates"}),
                )
                .unwrap(),
            },
            ToolSet::Core,
            true,
        )
        .unwrap();
        assert_eq!(routed.computer.as_deref(), Some("vps"));
        assert_eq!(
            routed.invocation,
            Invocation::UseWorkspace {
                project: Some("api".to_owned()),
                path: Some("crates".to_owned()),
            }
        );

        let list = invocation(
            &ToolCall {
                name: "list_directory".to_owned(),
                arguments: Map::new(),
            },
            ToolSet::Core,
            false,
        )
        .unwrap();
        assert_eq!(list.invocation, Invocation::ListDirectory { path: None });

        let git = ToolCall {
            name: "git_status".to_owned(),
            arguments: Map::new(),
        };
        assert_eq!(
            invocation(&git, ToolSet::Full, true),
            Err(Refusal::UnknownTool)
        );
    }
}
