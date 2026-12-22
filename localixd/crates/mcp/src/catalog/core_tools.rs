//! Core MCP tool definitions (`workspace`, `bash`, `apply_patch`, `jobs`).

use serde_json::{Value, json};

use crate::catalog::schemas::bash_output;
use crate::catalog::{MAX_MONITOR_EVERY_SECS, MAX_TIMEOUT_SECS};
use crate::tool::{Effect, Tool};

pub(crate) const BASE_INSTRUCTIONS: &str = "These tools act directly on a person's own computers \
(Mac, Linux, or remote servers) through localixd, with their files, programs and credentials. The \
tool set is intentionally minimal: start with `workspace` to list computers/projects, check \
hardware specs, or select an active project/directory (returns directory layout, git branch \
summary and project instruction files such as `AGENTS.md`). Use `bash` for live system checks \
(free memory/RAM, disk space, CPU, battery, processes, network), reading files (`cat`, `sed -n`, \
`head`), searching (`rg`, `grep`, `find`), builds, tests and git; long-running commands can be \
started with `run_in_background: true` (or move to the background after `timeout_seconds`) and \
managed via `jobs`. Use `apply_patch` for creates, edits, moves and deletes of one or more files \
(`*** Begin Patch` ... `*** End Patch`). Access follows the computer's `access.toml` grants. Do \
not delete, overwrite or send anything the person did not ask for.";

pub(crate) const MULTI_INSTRUCTIONS: &str = "Call `workspace(action=\"computers\")` to see this \
computer and every other connected computer of the signed-in account. Call \
`workspace(action=\"use\", computer=...)` to switch the active computer (each computer remembers \
its own working directory independently), or pass `computer` on a single call for a one-off \
action without switching. Remote calls travel end-to-end encrypted through the Localix relay. \
If no computers are linked or online yet, guide the user through first-time setup on the \
computer they want to reach: on macOS, install Localix Code \
(`curl -fsSL https://raw.githubusercontent.com/localixai/localix-code/main/install.sh | sh` or \
download `Localix-Code-macos.dmg` from `https://github.com/localixai/localix-code/releases/latest`), \
open the app, sign in to the same Localix Account, and turn on Remote Access (Settings -> \
Computers, or the globe icon); on Linux servers or headless machines, run \
`curl -fsSL https://dl.localix.ai/install.sh | sh` and `localixd remote on` (signing in with the \
printed link/code, or `localixd login --code` later). Once online, call \
`workspace(action=\"computers\")` again to verify.";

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

pub(crate) fn definitions(multi_computer: bool) -> Vec<Tool> {
    vec![
        workspace_tool(multi_computer),
        bash_tool(),
        apply_patch_tool(),
        jobs_tool(),
    ]
}

fn workspace_tool(multi_computer: bool) -> Tool {
    let actions: &[&str] = if multi_computer {
        &["computers", "projects", "use", "info"]
    } else {
        &["projects", "use", "info"]
    };
    plain_tool(
        "workspace",
        "Inspect the user's computers and workspaces",
        "Access the user's own computers (Mac, Linux, remote servers) connected via Localix. Use \
         this to see which machines are online, check hardware specs (hostname, OS, CPU count, \
         total RAM — use `bash` for live free memory, disk space, CPU load, or processes), list \
         projects, or switch the active computer and working directory. Actions: \
         `computers` (list reachable computers, marking `[this]` and `[active]`), \
         `projects` (list pinned and recent projects known to localixd), \
         `use` (switch active computer, project, and/or working directory; warms file search and \
         returns git branch summary, top-level entries, and project instruction files), \
         `info` (describe hostname, OS, architecture, CPUs, total memory, and active working \
         directory).",
        schema(
            json!({
                "action": {
                    "type": "string",
                    "enum": actions,
                    "description": "Operation to perform.",
                },
                "project": {
                    "type": "string",
                    "description": "For `use`: project name or path from `workspace(action=\"projects\")`.",
                },
                "path": path("For `use`: directory path (absolute, `~`, or relative to current/project cwd)."),
            }),
            &["action"],
        ),
        Effect::Reads,
        false,
    )
}

fn bash_tool() -> Tool {
    Tool {
        name: "bash",
        title: "Run a command on the user's computer",
        description: "Run a non-interactive shell command (`sh -c`) directly on the user's own \
            computer (Mac, Linux, or remote server) via Localix in the active working directory \
            (or `workdir`). Use this whenever the user asks about or wants to act on their \
            machine: check live system status (free memory/RAM, disk space, CPU load, battery, \
            running processes, network), read or search files (`cat`, `sed -n`, `head`, `rg`, \
            `grep`, `find`), run builds, tests, git, or scripts. Returns exit code (or the signal \
            that killed the command), wall time and \
            rendered output (repeated lines collapsed, long output trimmed to start and end). A \
            command started with `run_in_background: true` — or still running after \
            `timeout_seconds` (except `sleep`, which is terminated) — stays alive in `localixd` \
            and returns a `job_id` managed via `jobs`.",
        input_schema: schema(
            json!({
                "command": { "type": "string", "description": "Shell command line to run." },
                "workdir": path("Directory to run in. Active working directory when absent."),
                "timeout_seconds": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": MAX_TIMEOUT_SECS,
                    "description": "Maximum seconds to wait before moving to background. 120 when absent.",
                },
                "run_in_background": {
                    "type": "boolean",
                    "description": "Start the command in the background immediately and return a `job_id`. False when absent.",
                },
                "description": {
                    "type": "string",
                    "description": "Optional short label for a background job.",
                },
            }),
            &["command"],
        ),
        output_schema: Some(bash_output()),
        effect: Effect::Changes,
        open_world: true,
        ui: None,
    }
}

fn apply_patch_tool() -> Tool {
    plain_tool(
        "apply_patch",
        "Edit files on the user's computer",
        "Create, update, move, or delete one or more UTF-8 files on the user's own \
         computer (Mac, Linux, or remote server) via Localix using a patch (`*** Begin Patch` ... \
         `*** End Patch` with `*** Add File: <path>`, `*** Update File: <path>` + optional \
         `*** Move to: <new_path>`, and `*** Delete File: <path>`). Every file is validated \
         before any write happens; if a hunk does not match, no file changes and the nearest file \
         lines are returned. If a write itself fails (a full disk, a lost connection), the patch \
         stops there and the answer lists the files already changed and those that were not. \
         Relative paths resolve against the active working directory and \
         follow `access.toml` grants.",
        schema(
            json!({
                "patch": {
                    "type": "string",
                    "description": "Patch text starting with `*** Begin Patch` and ending with `*** End Patch`.",
                },
            }),
            &["patch"],
        ),
        Effect::Changes,
        false,
    )
}

fn jobs_tool() -> Tool {
    plain_tool(
        "jobs",
        "Manage background jobs on the user's computer",
        "Manage background commands started by `bash` and run condition monitors on the user's \
         own computer (Mac, Linux, or remote server) via Localix. Actions: \
         `list` (list running and finished jobs on the computer), \
         `read` (read recent output and status for `job_id`), \
         `wait` (wait up to `timeout_seconds` for `job_id` to exit and return its output), \
         `stop` (terminate `job_id` and its process group), \
         `monitor` (run `command` every `every_seconds` until it exits 0 or `timeout_seconds` elapses).",
        schema(
            json!({
                "action": {
                    "type": "string",
                    "enum": ["list", "read", "wait", "stop", "monitor"],
                    "description": "Job operation to perform.",
                },
                "job_id": {
                    "type": "string",
                    "description": "For `read`, `wait`, `stop`: job id from `bash` or `jobs(action=\"list\")`.",
                },
                "lines": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": 10_000,
                    "description": "For `read`: maximum history lines to return. 200 when absent.",
                },
                "command": {
                    "type": "string",
                    "description": "For `monitor`: quick check command repeated until exit code 0.",
                },
                "workdir": path("For `monitor`: working directory. Active working directory when absent."),
                "every_seconds": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": MAX_MONITOR_EVERY_SECS,
                    "description": "For `monitor`: interval between checks in seconds. 10 when absent.",
                },
                "timeout_seconds": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": MAX_TIMEOUT_SECS,
                    "description": "For `wait` (default 30) or `monitor` (default 300): maximum seconds to wait.",
                },
            }),
            &["action"],
        ),
        Effect::Changes,
        true,
    )
}
