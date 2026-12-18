# Remote MCP

Reach your computers' projects, files, search and shell from any MCP client — over HTTPS at `https://mcp.localix.ai/computer` or locally over stdio with `localixd mcp`.

## Remote MCP over HTTPS

Add this address as a remote MCP server in any client that supports Streamable HTTP and OAuth 2.1:

```text
https://mcp.localix.ai/computer
```

When the client connects, it discovers Localix ID (`https://id.localix.ai`) via RFC 9728 metadata and asks you to sign in to your Localix Account (Bearer or DPoP). Once signed in, the server lists your account's online computers and connects to them through the relay with end-to-end `Noise_IK` encryption.

Both the stateless `2026-07-28` MCP revision (`server/discover`, `Mcp-Method`/`Mcp-Name` header mirrors with RFC 9110 OWS trimming, `ttlMs`/`cacheScope`, SEP-2164 `-32602` resource-not-found errors) and legacy revisions (`2025-11-25` back to `2024-11-05`) are served side by side over the same endpoint.

### Requirements on the computer

- Localix Code (or `localixd serve`) is running and signed in to the same Localix Account.
- Remote Access is turned on (`localixd remote on`).
- `[relay] admission = "account"` in `daemon.toml` (the default). Computers set to trust-log admission (`admission = "log"`) are not reached through the remote MCP server.

## Local MCP over stdio

If your MCP client runs on the same computer and speaks stdio, point it at `localixd mcp`:

```sh
localixd mcp
```

`localixd mcp` serves both this computer and every other online computer on your account (end-to-end encrypted through the relay), supporting the same `2026-07-28` and legacy MCP revisions, resources and terminal MCP App view.

Useful flags:

- `--machine <name|id>` — pin a default remote computer when `computer` is omitted.
- `--project <name>` — start in a named project from `list_projects`.
- `--cwd <path>` — start in a specific directory.
- `--local-only` — expose only this computer and omit `list_computers`.
- `--tools full` — add persistent interactive terminal tools alongside the core set.

## Tools

The default (`core`) tool set exposes:

| Tool | What it does |
| --- | --- |
| `list_computers` | List connected computers of the signed-in account, marking `[this]` and `[active]` |
| `list_projects` | List pinned and recent projects known to `localixd` |
| `use_workspace` | Switch the active computer, project or working directory; warms file search and returns a git and directory snapshot with project instructions |
| `search_files` | Fast filename search over `localixd`'s warm project index |
| `list_directory` | List files, folders and symlinks in a directory |
| `read_file` | Read a UTF-8 text file with 1-based line numbers |
| `write_file` | Create or atomically replace a file |
| `edit_file` | Replace exact text in a file with optimistic locking |
| `shell` | Run a one-shot command in the active working directory (returns `structuredContent` with exit code, timing and output) |
| `system_info` | Show hostname, OS, architecture, CPUs, memory and active working directory (returns `structuredContent`) |

Tools that emit `structuredContent` (`shell`, `system_info`, and the PTY terminal tools) declare JSON Schema `outputSchema` definitions and always include a full plain-text fallback in `content`.

With `--tools full` (or `tools = "full"` on a self-hosted `code-mcp` instance), persistent PTY terminal tools are added: `terminal_open`, `terminal_input`, `terminal_wait`, `terminal_read`, `terminal_list`, `terminal_close`, plus the app-only `terminal_snapshot` tool (`visibility: ["app"]`) used by the terminal view to render styled frames. Terminals opened through MCP stay alive in `localixd` and can be viewed in Localix Code.

## Resources and MCP Apps

Both `code-mcp` and `localixd mcp` advertise `capabilities.resources` and the MCP Apps extension (`io.modelcontextprotocol/ui`, MIME type `text/html;profile=mcp-app`):

- **`ui://localix/terminal`** — self-contained HTML5 MCP App linked to `shell` and `terminal_*` via `_meta.ui.resourceUri`. Hosts that support MCP Apps render command output, exit status, timing, copy/expand controls, and live interactive PTY frames (with input and `Ctrl+C`); clients without MCP Apps support ignore `_meta.ui` and read the text output as usual.
- **`localix://file/{path}`** — resource URI template (`resources/templates/list`) for reading UTF-8 files from the active computer and working directory, following that machine's `access.toml` grants.

## Access and security

- Every call and resource read runs as you on the target computer and follows its `~/.localixd/access.toml` grants.
- Turning Remote Access off on a computer stops remote MCP access to that computer at once.
- When `code-mcp` binds a loopback address, it validates the `Host` header against loopback hosts and the configured resource host to prevent DNS rebinding.
- See [Security and privacy](security.md) and [How the relay works](relay.md) for what each part can see.
