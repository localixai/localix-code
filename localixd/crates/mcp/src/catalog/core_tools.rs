//! Core MCP tool definitions (`list_computers`, `list_projects`, `use_workspace`, `search_files`,
//! `list_directory`, `read_file`, `write_file`, `edit_file`, `shell`, `system_info`).

use serde_json::{Value, json};

use crate::catalog::schemas::{shell_output, system_info_output};
use crate::catalog::{MAX_SEARCH_LIMIT, MAX_TIMEOUT_SECS};
use crate::resource::TERMINAL_APP_URI;
use crate::tool::{Effect, Tool, ToolUi};

pub(crate) const BASE_INSTRUCTIONS: &str = "These tools act on a person's own computers through \
localixd, with their files, programs and credentials. Start by calling `list_projects` or \
`use_workspace` to select a project or directory: `use_workspace` sets the active working \
directory for subsequent calls, warms fast file search, and returns the directory layout, git \
branch summary and any project instruction files (`AGENTS.md`, etc.) from the repository root \
down to the working directory. Once a workspace is active, pass relative paths to `search_files`, \
`list_directory`, `read_file`, `write_file`, `edit_file` and `shell` (omitting `cwd` or `path` \
uses the active working directory; `~` expands to the home directory). Use `search_files` to find \
files by name; use `shell` for builds, tests, git and content search (`rg`, `grep`). Access \
follows the computer's `access.toml` grants. Do not delete, overwrite or send anything the person \
did not ask for.";

pub(crate) const MULTI_INSTRUCTIONS: &str = "Call `list_computers` to see this computer and every \
other connected computer of the signed-in account. Call `use_workspace(computer=...)` to switch \
the active computer (each computer remembers its own working directory independently), or pass \
`computer` on a single call for a one-off lookup without switching. Remote calls travel \
end-to-end encrypted through the Localix relay.";

pub(crate) fn schema(properties: Value, required: &[&str]) -> Value {
    let mut object = serde_json::Map::new();
    object.insert("type".to_owned(), Value::from("object"));
    object.insert("properties".to_owned(), properties);
    object.insert("required".to_owned(), json!(required));
    object.insert("additionalProperties".to_owned(), Value::from(false));
    Value::Object(object)
}

pub(crate) fn path(what: &str) -> Value {
    json!({ "type": "string", "description": what })
}

pub(crate) fn plain_tool(
    name: &'static str,
    title: &'static str,
    description: &'static str,
    input_schema: Value,
    effect: Effect,
    open_world: bool,
) -> Tool {
    Tool {
        name,
        title,
        description,
        input_schema,
        output_schema: None,
        effect,
        open_world,
        ui: None,
    }
}

pub(crate) fn list_computers() -> Tool {
    plain_tool(
        "list_computers",
        "List connected computers",
        "List this computer and the signed-in account's other computers reachable through the \
         Localix relay, marking `[this]` and `[active]`.",
        schema(json!({}), &[]),
        Effect::Reads,
        false,
    )
}

pub(crate) fn definitions() -> Vec<Tool> {
    vec![
        list_projects_tool(),
        use_workspace_tool(),
        search_files_tool(),
        list_directory_tool(),
        read_file_tool(),
        write_file_tool(),
        edit_file_tool(),
        shell_tool(),
        system_info_tool(),
    ]
}

fn list_projects_tool() -> Tool {
    plain_tool(
        "list_projects",
        "List known projects",
        "List pinned and recent projects known to localixd on the target computer (filtered by \
         access grants), showing each project's name and path for `use_workspace`.",
        schema(json!({}), &[]),
        Effect::Reads,
        false,
    )
}

fn use_workspace_tool() -> Tool {
    plain_tool(
        "use_workspace",
        "Select active workspace",
        "Switch the active computer, project and/or working directory for subsequent tool calls, \
         warm fast file search, and return an orientation snapshot (git branch summary, top-level \
         entries and project instruction files from the repo root to cwd). Call with no arguments \
         to inspect the current workspace; call with only `computer` to switch machines and list \
         that machine's projects.",
        schema(
            json!({
                "project": {
                    "type": "string",
                    "description": "Project name or path from `list_projects`.",
                },
                "path": path(
                    "Directory path (absolute, `~`, or relative to current/project cwd). \
                     Combine with `project` to enter a subfolder of that project.",
                ),
            }),
            &[],
        ),
        Effect::Reads,
        false,
    )
}

fn search_files_tool() -> Tool {
    plain_tool(
        "search_files",
        "Search files by name",
        "Fast filename search over localixd's warm project index (up to 200,000 files). Pass an \
         empty `query` to list the shortest paths. Searches the active working directory when \
         `path` is omitted.",
        schema(
            json!({
                "query": {
                    "type": "string",
                    "description": "Filename substring or fuzzy query (empty lists shortest paths).",
                },
                "path": path("Directory to search. Active working directory when absent."),
                "limit": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": MAX_SEARCH_LIMIT,
                    "description": "Maximum matches to return. 50 when absent.",
                },
            }),
            &["query"],
        ),
        Effect::Reads,
        false,
    )
}

fn list_directory_tool() -> Tool {
    plain_tool(
        "list_directory",
        "List a directory",
        "List what a directory holds: folders end with `/`, files show size in bytes, symbolic \
         links are marked. Lists the active working directory when `path` is omitted.",
        schema(
            json!({ "path": path("Directory to list. Active working directory when absent.") }),
            &[],
        ),
        Effect::Reads,
        false,
    )
}

fn read_file_tool() -> Tool {
    plain_tool(
        "read_file",
        "Read a file",
        "Read a UTF-8 text file and return its lines prefixed with 1-based line numbers. Relative \
         paths resolve against the active working directory.",
        schema(
            json!({
                "path": path("File to read (relative to active working directory, `~`, or absolute)."),
                "offset": { "type": "integer", "minimum": 1, "description": "First 1-based line to return." },
                "limit": { "type": "integer", "minimum": 1, "description": "Maximum lines to return. 2000 when absent." },
            }),
            &["path"],
        ),
        Effect::Reads,
        false,
    )
}

fn write_file_tool() -> Tool {
    plain_tool(
        "write_file",
        "Write a file",
        "Write a file whole: create it (with missing parent directories) or replace its content \
         atomically. To change part of a file use `edit_file`. Relative paths resolve against the \
         active working directory.",
        schema(
            json!({
                "path": path("File to write (relative to active working directory, `~`, or absolute)."),
                "content": { "type": "string", "description": "The file's whole new content." },
            }),
            &["path", "content"],
        ),
        Effect::Replaces,
        false,
    )
}

fn edit_file_tool() -> Tool {
    plain_tool(
        "edit_file",
        "Edit a file",
        "Replace `old_text` with `new_text` in a file using optimistic locking. `old_text` must \
         match exactly and occur once unless `replace_all` is true. On ambiguity or mismatch, \
         returns the matching or closest line numbers to copy from.",
        schema(
            json!({
                "path": path("File to edit (relative to active working directory, `~`, or absolute)."),
                "old_text": { "type": "string", "description": "Exact text to find." },
                "new_text": { "type": "string", "description": "Replacement text." },
                "replace_all": { "type": "boolean", "description": "Replace every occurrence. False when absent." },
            }),
            &["path", "old_text", "new_text"],
        ),
        Effect::Changes,
        false,
    )
}

fn shell_tool() -> Tool {
    Tool {
        name: "shell",
        title: "Run a shell command",
        description: "Run a command line in the active working directory (or `cwd`) and return \
            its exit code, wall time and rendered output (repeated lines collapsed, long output \
            trimmed to start and end). Use it for builds, tests, git and content search (`rg`, \
            `grep`). Each call starts a fresh shell. A command still running after \
            `timeout_seconds` is terminated with its process group.",
        input_schema: schema(
            json!({
                "command": { "type": "string", "description": "The command line to run." },
                "cwd": path("Directory to run in. Active working directory when absent."),
                "timeout_seconds": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": MAX_TIMEOUT_SECS,
                    "description": "Maximum seconds to wait. 120 when absent.",
                },
            }),
            &["command"],
        ),
        output_schema: Some(shell_output()),
        effect: Effect::Changes,
        open_world: true,
        ui: Some(ToolUi {
            resource_uri: TERMINAL_APP_URI,
            visibility: None,
        }),
    }
}

fn system_info_tool() -> Tool {
    Tool {
        name: "system_info",
        title: "Describe the computer",
        description: "Return the computer's name, hostname, operating system, architecture, \
            CPUs, memory, home directory and active working directory.",
        input_schema: schema(json!({}), &[]),
        output_schema: Some(system_info_output()),
        effect: Effect::Reads,
        open_world: false,
        ui: None,
    }
}
