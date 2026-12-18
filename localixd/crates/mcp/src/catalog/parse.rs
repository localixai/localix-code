//! Strict parsing of MCP `tools/call` arguments into typed [`Invocation`] values.

use super::arguments::Arguments;
use super::{
    DEFAULT_COLS, DEFAULT_MONITOR_EVERY_SECS, DEFAULT_MONITOR_TIMEOUT_SECS, DEFAULT_ROWS,
    DEFAULT_TERMINAL_LINES, DEFAULT_TIMEOUT_SECS, Invocation, MAX_MONITOR_EVERY_SECS,
    MAX_TIMEOUT_SECS, Refusal, RoutedInvocation, ToolSet, WaitKind,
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
    let computer = if multi_computer {
        args.optional_text("computer")?
    } else {
        None
    };
    let parsed = match call.name.as_str() {
        "workspace" => parse_workspace(&mut args, multi_computer, computer.is_some())?,
        "bash" => parse_bash(&mut args)?,
        "apply_patch" => Invocation::ApplyPatch {
            patch: args.text("patch")?,
        },
        "jobs" => parse_jobs(&mut args)?,
        "terminal" if tools == ToolSet::Full => parse_terminal(&mut args)?,
        "terminal_snapshot" if tools == ToolSet::Full => Invocation::TerminalSnapshot {
            terminal_id: args.text("terminal_id")?,
        },
        _ => return Err(Refusal::UnknownTool),
    };
    args.finish()?;
    Ok(RoutedInvocation {
        computer,
        invocation: parsed,
    })
}

fn parse_workspace(
    args: &mut Arguments<'_>,
    multi_computer: bool,
    has_computer: bool,
) -> Result<Invocation, Refusal> {
    let action = args.text("action")?;
    match action.as_str() {
        "computers" => {
            if !multi_computer {
                return Err(Refusal::BadArguments(
                    "`action` \"computers\" is unavailable in `--local-only` mode".to_owned(),
                ));
            }
            if has_computer {
                return Err(Refusal::BadArguments(
                    "`computer` is not accepted when `action` is \"computers\"".to_owned(),
                ));
            }
            Ok(Invocation::WorkspaceComputers)
        }
        "projects" => Ok(Invocation::WorkspaceProjects),
        "use" => Ok(Invocation::WorkspaceUse {
            project: args.optional_text("project")?,
            path: args.optional_text("path")?,
        }),
        "info" => Ok(Invocation::WorkspaceInfo),
        other => {
            let valid = if multi_computer {
                "computers, projects, use, info"
            } else {
                "projects, use, info"
            };
            Err(Refusal::BadArguments(format!(
                "`action` must be one of {valid} (got `{other}`)"
            )))
        }
    }
}

fn parse_bash(args: &mut Arguments<'_>) -> Result<Invocation, Refusal> {
    Ok(Invocation::Bash {
        command: args.text("command")?,
        workdir: args.optional_text("workdir")?,
        timeout_secs: args
            .optional_count("timeout_seconds", 1, MAX_TIMEOUT_SECS)?
            .unwrap_or(DEFAULT_TIMEOUT_SECS),
        run_in_background: args.optional_flag("run_in_background")?.unwrap_or(false),
        description: args.optional_text("description")?,
    })
}

fn parse_jobs(args: &mut Arguments<'_>) -> Result<Invocation, Refusal> {
    let action = args.text("action")?;
    match action.as_str() {
        "list" => Ok(Invocation::JobsList),
        "read" => Ok(Invocation::JobsRead {
            job_id: args.text("job_id")?,
            lines: args
                .optional_count("lines", 1, 10_000)?
                .unwrap_or(DEFAULT_TERMINAL_LINES),
        }),
        "wait" => Ok(Invocation::JobsWait {
            job_id: args.text("job_id")?,
            timeout_secs: args
                .optional_count("timeout_seconds", 1, MAX_TIMEOUT_SECS)?
                .unwrap_or(30),
        }),
        "stop" => Ok(Invocation::JobsStop {
            job_id: args.text("job_id")?,
        }),
        "monitor" => Ok(Invocation::JobsMonitor {
            command: args.text("command")?,
            workdir: args.optional_text("workdir")?,
            every_secs: args
                .optional_count("every_seconds", 1, MAX_MONITOR_EVERY_SECS)?
                .unwrap_or(DEFAULT_MONITOR_EVERY_SECS),
            timeout_secs: args
                .optional_count("timeout_seconds", 1, MAX_TIMEOUT_SECS)?
                .unwrap_or(DEFAULT_MONITOR_TIMEOUT_SECS),
        }),
        other => Err(Refusal::BadArguments(format!(
            "`action` must be one of list, read, wait, stop, monitor (got `{other}`)"
        ))),
    }
}

fn parse_terminal(args: &mut Arguments<'_>) -> Result<Invocation, Refusal> {
    let action = args.text("action")?;
    match action.as_str() {
        "open" => Ok(Invocation::TerminalOpen {
            workdir: args.optional_text("workdir")?,
            command: args.optional_text("command")?,
            cols: args
                .optional_count("cols", 1, 1000)?
                .unwrap_or(DEFAULT_COLS),
            rows: args
                .optional_count("rows", 1, 1000)?
                .unwrap_or(DEFAULT_ROWS),
        }),
        "input" => parse_terminal_input(args),
        "wait" => parse_terminal_wait(args),
        "read" => parse_terminal_read(args),
        "list" => Ok(Invocation::TerminalList),
        "close" => Ok(Invocation::TerminalClose {
            terminal_id: args.text("terminal_id")?,
        }),
        other => Err(Refusal::BadArguments(format!(
            "`action` must be one of open, input, wait, read, list, close (got `{other}`)"
        ))),
    }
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
    use crate::catalog::definitions;

    fn map(v: &serde_json::Value) -> Map<String, serde_json::Value> {
        v.as_object().unwrap().clone()
    }

    #[test]
    fn exposes_compact_core_and_full_sets_with_ui_only_on_terminal() {
        let core = definitions(ToolSet::Core, true);
        let core_names: Vec<&str> = core.iter().map(|t| t.name).collect();
        assert_eq!(core_names, vec!["workspace", "bash", "apply_patch", "jobs"]);
        assert!(core.iter().all(|t| t.ui.is_none()));

        let full = definitions(ToolSet::Full, true);
        let full_names: Vec<&str> = full.iter().map(|t| t.name).collect();
        assert_eq!(
            full_names,
            vec![
                "workspace",
                "bash",
                "apply_patch",
                "jobs",
                "terminal",
                "terminal_snapshot",
            ]
        );
        let bash = full.iter().find(|t| t.name == "bash").unwrap();
        assert!(bash.ui.is_none());
        let term = full.iter().find(|t| t.name == "terminal").unwrap();
        assert!(term.ui.is_some());

        let call = ToolCall {
            name: "workspace".to_owned(),
            arguments: map(&json!({ "action": "use", "computer": "mini", "project": "code" })),
        };
        let routed = invocation(&call, ToolSet::Core, true).unwrap();
        assert_eq!(routed.computer.as_deref(), Some("mini"));
        assert_eq!(
            routed.invocation,
            Invocation::WorkspaceUse {
                project: Some("code".to_owned()),
                path: None,
            }
        );

        let local_computers = ToolCall {
            name: "workspace".to_owned(),
            arguments: map(&json!({ "action": "computers" })),
        };
        assert!(matches!(
            invocation(&local_computers, ToolSet::Core, false),
            Err(Refusal::BadArguments(_))
        ));

        let term_in_core = ToolCall {
            name: "terminal".to_owned(),
            arguments: map(&json!({ "action": "list" })),
        };
        assert_eq!(
            invocation(&term_in_core, ToolSet::Core, true),
            Err(Refusal::UnknownTool)
        );
    }
}
