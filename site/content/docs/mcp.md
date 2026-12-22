# Remote MCP

Reach your computers' projects, files, shell, background jobs and interactive terminals from any MCP client — over HTTPS at `https://mcp.localix.ai/computer` or locally over stdio with `localixd mcp`.

## Remote MCP over HTTPS

Add this address as a remote MCP server in any client that supports Streamable HTTP and OAuth 2.1:

```text
https://mcp.localix.ai/computer
```

When the client connects, it discovers Localix ID (`https://id.localix.ai`) via RFC 9728 metadata and asks you to sign in to your Localix Account (Bearer or DPoP). Once signed in, the server lists your account's online computers and connects to them through the relay with end-to-end `Noise_IK` encryption.

Both the stateless `2026-07-28` MCP revision (`server/discover`, `Mcp-Method`/`Mcp-Name` header mirrors with RFC 9110 OWS trimming, `ttlMs`/`cacheScope`, SEP-2164 `-32602` resource-not-found errors) and legacy revisions (`2025-11-25` back to `2024-11-05`) are served side by side over the same endpoint.

### Requirements on the computer

- Localix Code (or `localixd serve`) is running and signed in to the same Localix Account.
- Remote Access is turned on (`localixd remote on`, or **Settings → Computers** in Localix Code).
- `[relay] admission = "account"` in `~/.localixd/daemon.toml` (the default). Computers set to trust-log admission (`admission = "log"`) are not reached through the remote MCP server.

If no computer is linked to your account yet, calling `workspace(action="computers")` (or any other tool) returns step-by-step installation and sign-in instructions so the agent can guide you through first-time setup directly in chat.

## Local MCP over stdio

If your MCP client runs on the same computer and speaks stdio, point it at `localixd mcp`:

```sh
localixd mcp
```

`localixd mcp` serves both this computer and every other online computer on your account (end-to-end encrypted through the relay), supporting the same `2026-07-28` and legacy MCP revisions, resources and terminal MCP App view.

Useful flags:

- `--machine <name|id>` — pin a default remote computer when `computer` is omitted.
- `--project <name>` — start in a named project from `workspace(action="projects")`.
- `--cwd <path>` — start in a specific directory.
- `--local-only` — expose only this computer and omit `workspace(action="computers")` and the `computer` parameter.
- `--tools full` — add the interactive PTY `terminal` tool and `ui://localix/terminal` MCP App alongside the core set.

## Tools

The tool set is intentionally compact. Every tool accepts an optional `computer` parameter (except when `--local-only` is set) to target another online machine for a single call without switching the active computer.

The default (`core`) tool set exposes four tools:

| Tool | Actions / modes | What it does |
| --- | --- | --- |
| `workspace` | `computers`, `projects`, `use`, `info` | List reachable computers and projects, switch the active computer/project/working directory (warms file search and returns a git summary, directory preview and project instructions), and inspect machine specs (`readOnlyHint: true`) |
| `bash` | `command`, `workdir`, `timeout_seconds`, `run_in_background`, `description` | Run a non-interactive shell command for reading files (`cat`, `sed -n`, `head`), searching (`rg`, `grep`, `find`), builds, tests and git. Returns `structuredContent` (portable `outputSchema`) and a plain-text report. Long commands started with `run_in_background: true` — or still running after `timeout_seconds` (except `sleep`) — stay alive in `localixd` and return a `job_id` |
| `apply_patch` | `patch` (`*** Begin Patch` … `*** End Patch`) | Create, update, move or delete one or more UTF-8 files in two phases (validates every hunk before writing; a write that then fails stops the patch, and the answer lists what was changed), with CAS locking and `access.toml` enforcement |
| `jobs` | `list`, `read`, `wait`, `stop`, `monitor` | Manage background commands started by `bash` (stateless across server restarts) and run condition monitors that repeat a check command until exit code `0` or timeout |

With `--tools full` (enabled on `https://mcp.localix.ai/computer` and via `tools = "full"` on self-hosted `code-mcp`), the interactive PTY tool and MCP App view are added:

| Tool | Actions / modes | What it does |
| --- | --- | --- |
| `terminal` | `open`, `input`, `wait`, `read`, `list`, `close` | Manage persistent interactive PTY terminals in `localixd` (REPLs, dev servers, SSH, prompts) that stay alive in `localixd` and can be viewed in Localix Code. Linked to `ui://localix/terminal` via `_meta.ui.resourceUri` |
| `terminal_snapshot` *(app-only)* | `terminal_id` | Hidden from the model (`visibility: ["app"]`); called by the `ui://localix/terminal` view to fetch styled `TerminalFrame` snapshots |

## Resources and MCP Apps

Both `code-mcp` and `localixd mcp` advertise `capabilities.resources`:

- **`localix://file/{path}`** — resource URI template (`resources/templates/list`) for reading UTF-8 files from the active computer and working directory, following that machine's `access.toml` grants.
- **`ui://localix/terminal`** *(only in `tools = "full"` / `--tools full`)* — self-contained HTML5 MCP App (`io.modelcontextprotocol/ui`, MIME type `text/html;profile=mcp-app`) linked exclusively to `terminal` (not `bash`, so routine shell commands never spawn redundant UI frames). Hosts that support MCP Apps render live interactive PTY frames with keyboard input, `Ctrl+C`, refresh, copy and fullscreen controls; clients without MCP Apps support ignore `_meta.ui` and read the text output as usual.

## Access and security

- Every call and resource read runs as you on the target computer and follows its `~/.localixd/access.toml` grants.
- Turning Remote Access off on a computer stops remote MCP access to that computer at once.
- A project's instructions come from the project alone: `@path` in its `AGENTS.md` brings in a file under the repository's root (or the opened folder where there is no repository), and a line that names a file anywhere else stays as written.
- A computer knows the server by its key, so what you set for it in `localixd devices` (a revoke, a narrower role) holds for as long as the key does. A self-hosted `code-mcp` takes that key from the environment variable `MCP_SERVER_KEY`: 64 hex characters (`openssl rand -hex 32`), kept as a secret. Without it `code-mcp` starts only when its `resource` is on a loopback address.
- When `code-mcp` binds a loopback address, it validates the `Host` header against loopback hosts and the configured resource host to prevent DNS rebinding.
- See [Security and privacy](security.md) and [How the relay works](relay.md) for what each part can see.
