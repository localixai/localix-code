# The app, protocol and updates (design)

The app is one per user and holds the window and all its state. Its API is JSON-RPC on a unix
socket: `llxcode open [DIR]` is its client, and so are scripts and the end-to-end run
(`apps/desktop/scripts/api.mjs`). A terminal of the app is a plain terminal: nothing of the app
is put in its environment, and a program in it does not control the window. The agent in the
app's chat is the one that controls the window, through an MCP server the app gives each chat
session (`agent/`). The desk calls no model and knows no agent. Each part below is built test
first; a live check uses a hidden window only.

## Layers

```text
llxcode open, a script ──one socket a call──▶ the app ──▶ window, tabs, PTYs
                                               (one per user, holds all the state)
an agent in the chat ──MCP──▶ the app
```

## One app per user

- `serve` takes a lock at a fixed per-user path (by uid), independent of `LLXCODE_HOME` and
  of the build, and holds it for its life. A second `serve` exits 0, quietly, when an app of
  the same build already runs; when another build runs, it starts nothing and the client reaches
  the running app (and replaces it only through the handoff below).
- Only the app creates a window and owns its life: open, show, hide, close, the tabs, the
  strip. No other process ever makes one.
- Two clients starting an app at the same moment end with one.
- `LLXCODE_HOME` only says where files go (logs, screenshots, comments). Tests get an app with no
  window that exists in test builds alone.

## The protocol (client and app)

- JSON-RPC 2.0, one frame per line. `initialize` first and once: protocol version, build,
  capabilities, both ways. The protocol grows by optional fields and new methods, both sides
  ignore what they do not know; a breaking change is a new protocol version.
- Requests carry an `id` and may be pipelined: answers come by `id`, calls on different tabs run
  at once.
- Notifications from the server, by subscription: `comment/added`, `tab/closed`,
  `app/quitting`. No polling.
- The API describes itself (`api/describe`): every method with its params as JSON Schema, the
  events, the window tool. A client holds no list of its own.
- Binary payloads (screenshots) travel on the same connection, as a frame that announces its
  length, not as a temporary file.
- Each request has an idempotency key: a call retried after a broken connection is not done
  twice.
- One request's panic or failure is that request's error; the app goes on.

## What survives a break

- Comments are kept by the app until their delivery is acknowledged, so a subscriber that
  reconnects loses none; it subscribes again and is told them again.
- The app outlives its window: a closed window or a crashed WebView opens again on the next
  call.

## Updates

One thing moves: the app.

- **The app.** `install.sh` (or the release's `Localix-Code-macos.zip`) replaces it whole. A running
  app is the old one until it quits; the next call starts the new one. Nothing outside the app
  names its program.
- **Client and server.** `initialize` compares protocol versions; a server of another protocol is
  named, never joined: quit it, and the next call starts this build's.

## Order

1. One server per user; a second start is quiet.
2. The protocol: `initialize`, ids and pipelining, notifications, binary screenshots, idempotent
   retries.
3. The app as the server; the API that describes itself.
4. The agent in the chat controls the window through MCP.
