# The agent's way into the window (MCP)

The agent in the app's chat controls the window through an MCP server of the app's. Nothing else
does: a program in a terminal of the app is a plain program.

## Layers

```text
agent/protocol.rs   MCP with no I/O: a message in, its answer out, both eras (agent/era.rs);
                    the tools are a port, `Toolbox`, it knows none of them
agent/grants.rs     a chat's grant by its token: 32 random bytes, in memory only, compared in
                    constant time, taken back when the chat's tab closes
agent/http.rs       the door: 127.0.0.1, a port the system picks, POST /mcp only, Bearer token,
                    any request with an Origin refused (403), JSON answers, keep-alive
server/agents.rs    the window's tools over the desk (`Toolbox`), and the grants a chat is given
                    (`desk::Agents`); the server opens the door as the first chat asks
desk/agents.rs      the port through which a chat's tab is granted, and the owner its agent is
kind::Tab           `agent_access()`: a chat tab's grant, sent to its page in the `begun` frame
ui/chat/host        the page gives every session it opens the server, as `mcpServers`
```

`agent` uses nothing of the crate; `server` implements both ports, so neither the protocol nor
the desk knows the other.

## Who may do what

- The person decides whether agents reach the window at all: Settings, Agents, Agent access, on
  by default. Off, a new chat is given no server, and every call of an agent that has one is
  refused with a sentence saying so; on again, those grants work again, at the same door.
- A chat's agent works as its chat: its owner is the chat's (`chat-<key>` in the project), so
  what it opens is its own and lands beside the chat (`Call.from` is the chat's key).
- It sees and acts on its own tabs only; another chat's or the person's are "not among yours".
  Another project is out of reach: the grant names one.
- The token goes only to the chat's page and from there to localixd and the agent. A new link
  of the chat is granted anew, and the old token is refused (401).

## Tools

One tool, `window`: what it does is its `action`, what it works on the tab's `kind`, and each
kind says its own fields (`kind::About`); a new thing in the window is a new kind, never a new
tool. A kind that is the person's alone (`Kind::tooled`, the Store) is left out of it.

- Its description and schema are the desk's own (`desk::description`, `desk::schema`), its guide
  a topic at a time with the `guide` action.
- `list` for a chat's agent: the panes of this chat's session (the chat itself marked
  `[this chat]`, the agent's own `[yours]`), then its tabs elsewhere, ending `Version N.`. Given
  `since: N` back, it says only the tabs new or changed and the ones closed, or that nothing
  changed (`desk/listed.rs`).

## Measured

`cargo test -p localix-code --release --lib -- --ignored --nocapture the_agents_way_in`, on an Apple
silicon laptop (2026-12-04):

| What | Budget | Measured |
| --- | --- | --- |
| `list` with 10 tabs, 200 calls on one connection, p50 | 5 ms | 0.50 ms |
| the same, p95 | 20 ms | 0.52 ms |
| `list` with 10 tabs, its size | 1500 bytes | 678 bytes |
| `list` again with `since`, nothing changed | 64 bytes | 32 bytes |
| a grant to its first `tools/list` answered | 50 ms | 0.4 ms |

The end-to-end run checks the whole way: its stand-in agent, given the server by localixd in
`session/new`, calls `window` with `list` and the answer names its chat (`apps/desktop/scripts/e2e.sh`, "the
chat's agent reaches the window's tools").
