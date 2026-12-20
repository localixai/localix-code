# Quick start

Three short paths: a client that talks to localixd, a relay that carries other devices to it, and
an agent of your own behind it. Each links to the page with the whole story.

## Connect a client

Install the daemon and add an agent ([README](https://github.com/localixai/localix-code/blob/main/localixd/README.md#quick-start)), then start `localixd acp`
as a child process and speak ACP v2 on its stdin and stdout, one JSON message a line. A whole client
in Python, which prints the agent's reply and allows each permission once:

```python
import json, subprocess

agent = subprocess.Popen(["localixd", "acp"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)

def write(message):
    agent.stdin.write(json.dumps(message) + "\n")
    agent.stdin.flush()

def call(id, method, params, until_idle=False):
    write({"jsonrpc": "2.0", "id": id, "method": method, "params": params})
    while True:
        message = json.loads(agent.stdout.readline())
        if message.get("method") == "session/request_permission":
            allow = next(o for o in message["params"]["options"] if o["kind"] == "allow_once")
            write({"jsonrpc": "2.0", "id": message["id"],
                   "result": {"outcome": {"outcome": "selected", "optionId": allow["optionId"]}}})
        update = message.get("params", {}).get("update", {})
        if update.get("sessionUpdate") == "agent_message_chunk":
            print(update["content"].get("text", ""), end="", flush=True)
        if message.get("id") == id and "method" not in message:
            if "error" in message or not until_idle:
                return message.get("error") or message["result"]
        if until_idle and update.get("sessionUpdate") == "state_update" and update["state"] == "idle":
            return update

call(1, "initialize", {"protocolVersion": 2, "info": {"name": "hello", "version": "1"},
                       "capabilities": {"_meta": {"ai.localix/protocol": 5}}})
session = call(2, "session/new", {"cwd": "/home/ana/shop", "mcpServers": []})["sessionId"]
call(3, "session/prompt", {"sessionId": session, "prompt": [{"type": "text", "text": "say hi"}]},
     until_idle=True)
```

The prompt's answer (`{"messageId": ...}`) comes as soon as the agent took it; the turn ends with
the `idle` `state_update`, which is why the prompt's call waits for that instead. What goes over
stdio, line by line:

```jsonl acp-v2
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":2,"info":{"name":"hello","version":"1"},"capabilities":{"_meta":{"ai.localix/protocol":5}}}}
{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":2,"info":{"name":"localixd","title":"Localix","version":"0.1.0"},"capabilities":{"_meta":{"ai.localix/protocol":5},"session":{"delete":{},"mcp":{"acp":{},"http":{},"stdio":{}},"options":{},"prompt":{"embeddedContext":{},"image":{}}}},"authMethods":[],"_meta":{"ai.localix/daemon":{"version":"0.1.0","protocol":5,"harnesses":[{"id":"claude-acp","name":"Claude Code","source":"installed","state":"ready"}]}}}}
{"jsonrpc":"2.0","id":2,"method":"session/new","params":{"cwd":"/home/ana/shop","mcpServers":[]}}
{"jsonrpc":"2.0","id":2,"result":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","_meta":{"ai.localix/harness":{"id":"claude-acp","name":"Claude Code"}}}}
{"jsonrpc":"2.0","id":3,"method":"session/prompt","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","prompt":[{"type":"text","text":"say hi"}]}}
{"jsonrpc":"2.0","method":"_ai.localix/sessions/changed","params":{"op":"created","sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","session":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","cwd":"/home/ana/shop","_meta":{"ai.localix/harness":{"id":"claude-acp","name":"Claude Code"},"ai.localix/turn":{"state":"running","since":"2026-11-29T12:00:00.000Z"}}},"cursor":"Lm2pQ7xR4vNa:1"}}
{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","update":{"sessionUpdate":"user_message","messageId":"lxd1-u1","content":[{"type":"text","text":"say hi"}],"_meta":{"ai.localix/place":{"turn":"1"},"ai.localix/prompt":{"idempotencyKey":"a3f0c1d2-5b6e-4f7a-8c9d-0e1f2a3b4c5d"}}},"_meta":{"ai.localix/cursor":"Kq3vX9mT2bLw:1","ai.localix/at":1795953600000}}}
{"jsonrpc":"2.0","id":3,"result":{"messageId":"lxd1-u1"}}
{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","update":{"sessionUpdate":"state_update","state":"running","_meta":{"ai.localix/place":{"turn":"1"}}},"_meta":{"ai.localix/cursor":"Kq3vX9mT2bLw:2","ai.localix/at":1795953600010}}}
{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","update":{"sessionUpdate":"agent_message_chunk","messageId":"lxd1-m2","content":{"type":"text","text":"Hi!"},"_meta":{"ai.localix/place":{"turn":"1","answer":"2"}}},"_meta":{"ai.localix/cursor":"Kq3vX9mT2bLw:3","ai.localix/at":1795953600900}}}
{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","update":{"sessionUpdate":"state_update","state":"idle","stopReason":"end_turn","_meta":{"ai.localix/place":{"turn":"1"}}},"_meta":{"ai.localix/cursor":"Kq3vX9mT2bLw:4","ai.localix/at":1795953601000}}}
```

The `session/new` answer above is cut to its id and harness; a real one also carries the model
select and the agent's other options. The session enters the list (`_ai.localix/sessions/changed`,
`created`) when its first turn begins, not when it is made. To start in another agent, put
`"_meta": {"ai.localix/harness": {"id": "codex-acp"}}` in `session/new`. A client that is not a
child process opens a WebSocket on `~/.localixd/daemon.sock` at `/acp` instead, one text frame per
message. In TypeScript, [the SDK](sdk.md) does all of this with types and checks every message.
Next: [protocol.md](protocol.md), from "Sessions" on.

## Write a relay

A relay lets a browser, a phone or another machine of the same Localix Account reach a machine
anywhere. The daemon dials out to it while it is signed in with remote access on; the relay only
passes bytes. The
minimum, as Localix Code's relay (`server/` of this repository) serves it:

```text
every upgrade                Sec-WebSocket-Protocol: localix-relay.v2 (else 426)
                             Authorization: Bearer <the account's token, aud = your origin> (else 401)
  send text {"challenge": "<32 random bytes>"}; read {"proof": {key, sig}} within 10 s
  verify the Ed25519 signature (else close 4403 proof); the device is the key's id

GET /v1/link                 read the hello; keep one link per device (close an older one 4409)
  ping it every 15 s (the daemon drops a link silent for 60 s)
  when a device wants this machine and no spare is held: send text {"open": "<id>"}

GET /v1/stream/spare         hold it; the next device for this machine is joined to it
GET /v1/stream/<id>          check the id is pending for this device (else 4404), join it

GET /v1/connect/<device>     check the machine is online and the same account's (else 4404),
                             then give it a stream as above

GET /v1/machines             bearer only: the account's machines online, as JSON
PUT /v1/machines/self        bearer only: {"remote": false|true}, remote access turned off or on (204)
DELETE /v1/machines/self     bearer only: the machine signed out; its row goes (204)

joined sockets               pass binary frames both ways, unchanged, in order; close on text (1003)
```

The frames the relay handles in the clear are these. A machine's hello on its link, and the frame
that asks it for a stream:

```json link hello
{
  "hello": {
    "name": "ana-laptop",
    "hostname": "ana-laptop.local",
    "version": "0.11.0",
    "noise": "L-V9o0fNYkMVKNqsX7spBzD_9oSvxM_C7ZCZX1jLO3Q",
    "admission": "account",
    "platform": "macos"
  }
}
```

```json link open
{ "open": "b3Kx9QwPz1Lm" }
```

Everything else on a joined stream is sealed. The device that connects makes or takes the pairing
code, opens the stream with the `0x02` (pairing) or `0x01` (open) handshake, and holds the keys;
the interop vectors in `crates/e2e/tests/fixtures/interop.json` are what it must pass, the
admission's proof among them. Next: [link.md](link.md).

## Add your own harness

Any program that speaks ACP on stdio can run behind the daemon. Add it to
`~/.localixd/harnesses.toml`:

```toml harnesses
[[harness]]
id = "my-agent"
name = "My agent"
argv = ["my-agent", "--acp"]
passEnv = ["MY_AGENT_*"]

[[harness.requires]]
command = "my-agent"
tested = "1.4.0"
install = "npm install -g my-agent"
```

Check that it runs, then start a session in it:

```sh
localixd harnesses                 # my-agent  My agent  ready
localixd harness check my-agent    # starts it, makes a session, closes it
```

```json acp-v2
{
  "jsonrpc": "2.0",
  "id": 2,
  "method": "session/new",
  "params": {
    "cwd": "/home/ana/shop",
    "mcpServers": [],
    "_meta": { "ai.localix/harness": { "id": "my-agent" } }
  }
}
```

A running `serve` reads the file again when it changes. To have its models in the daemon's model
select, the agent offers them as a select option of category `model`; to have its plan usage shown,
it puts the figures in `_meta` (or answers them from its own program over stdio) and `limits` names
the path. Next: [harnesses.md](harnesses.md).
