//! Core MCP tool definitions (`list_computers`, `shell`, file operations and `system_info`).

use serde_json::{Value, json};

use crate::catalog::MAX_TIMEOUT_SECS;
use crate::tool::{Effect, Tool};

pub(crate) const BASE_INSTRUCTIONS: &str = "These tools act on a person's own computers through \
localixd, with their files, programs and credentials. Start with `system_info` to learn the \
operating system and home directory. Use `shell` to search (`rg`, `grep`, `find`), build, test \
and run commands; use `read_file`, `write_file` and `edit_file` for exact file reads and edits. \
Paths are absolute, or relative to the home directory; `~` is the home directory. Access follows \
the computer's `access.toml` grants. Do not delete, overwrite or send anything the person did not \
ask for.";

pub(crate) const MULTI_INSTRUCTIONS: &str = "Call `list_computers` to see this computer and every \
other connected computer of the signed-in account. Pass `computer` (a name or device id from \
`list_computers`) to target another machine; omit `computer` to use the default computer. Remote \
calls travel end-to-end encrypted through the Localix relay.";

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

pub(crate) fn list_computers() -> Tool {
    Tool {
        name: "list_computers",
        title: "List connected computers",
        description: "List this computer and the signed-in account's other computers reachable \
            through the Localix relay, with each name and device id to pass as `computer`.",
        input_schema: schema(json!({}), &[]),
        effect: Effect::Reads,
        open_world: false,
    }
}

pub(crate) fn definitions() -> Vec<Tool> {
    vec![
        shell_tool(),
        read_file_tool(),
        write_file_tool(),
        edit_file_tool(),
        list_directory_tool(),
        system_info_tool(),
    ]
}

fn shell_tool() -> Tool {
    Tool {
        name: "shell",
        title: "Run a shell command",
        description: "Run a command line in the computer's shell and return its exit code and \
            rendered output. Each call starts a fresh shell: pass `cwd` or chain with `&&`. A \
            command still running after `timeout_seconds` is terminated with its process \
            group. Long output keeps its start and end.",
        input_schema: schema(
            json!({
                "command": { "type": "string", "description": "The command line to run." },
                "cwd": path("The directory to run it in. The home directory when absent."),
                "timeout_seconds": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": MAX_TIMEOUT_SECS,
                    "description": "Maximum seconds to wait. 120 when absent.",
                },
            }),
            &["command"],
        ),
        effect: Effect::Changes,
        open_world: true,
    }
}

fn read_file_tool() -> Tool {
    Tool {
        name: "read_file",
        title: "Read a file",
        description: "Read a UTF-8 text file and return its lines prefixed with 1-based line \
            numbers. Returns at most `limit` lines starting from `offset`.",
        input_schema: schema(
            json!({
                "path": path("The file to read."),
                "offset": { "type": "integer", "minimum": 1, "description": "First 1-based line to return." },
                "limit": { "type": "integer", "minimum": 1, "description": "Maximum lines to return. 2000 when absent." },
            }),
            &["path"],
        ),
        effect: Effect::Reads,
        open_world: false,
    }
}

fn write_file_tool() -> Tool {
    Tool {
        name: "write_file",
        title: "Write a file",
        description: "Write a file whole: create it (with missing parent directories) or \
            replace its content atomically. To change part of a file use `edit_file`.",
        input_schema: schema(
            json!({
                "path": path("The file to write."),
                "content": { "type": "string", "description": "The file's whole new content." },
            }),
            &["path", "content"],
        ),
        effect: Effect::Replaces,
        open_world: false,
    }
}

fn edit_file_tool() -> Tool {
    Tool {
        name: "edit_file",
        title: "Edit a file",
        description: "Replace `old_text` with `new_text` in a file using optimistic locking. \
            `old_text` must match exactly and occur once unless `replace_all` is true.",
        input_schema: schema(
            json!({
                "path": path("The file to edit."),
                "old_text": { "type": "string", "description": "Exact text to find." },
                "new_text": { "type": "string", "description": "Replacement text." },
                "replace_all": { "type": "boolean", "description": "Replace every occurrence. False when absent." },
            }),
            &["path", "old_text", "new_text"],
        ),
        effect: Effect::Changes,
        open_world: false,
    }
}

fn list_directory_tool() -> Tool {
    Tool {
        name: "list_directory",
        title: "List a directory",
        description: "List what a directory holds: folders end with `/`, files show size in \
            bytes, symbolic links are marked.",
        input_schema: schema(json!({ "path": path("The directory to list.") }), &["path"]),
        effect: Effect::Reads,
        open_world: false,
    }
}

fn system_info_tool() -> Tool {
    Tool {
        name: "system_info",
        title: "Describe the computer",
        description: "Return the computer's name, hostname, operating system, architecture, \
            CPUs, memory and home directory.",
        input_schema: schema(json!({}), &[]),
        effect: Effect::Reads,
        open_world: false,
    }
}
