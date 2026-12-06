# Terminals

A terminal is a program the daemon runs in a pseudo-terminal of its own, on its machine, for its
clients. A client opens one, and any device that may reach it attaches, reads what it wrote, types
into it, resizes it and closes it. It keeps running when every client has gone, so a phone can pick
up a terminal a laptop opened. The daemon does not know what runs in one: it carries bytes.

## What a terminal runs

What to run is the terminal's `source`, one of three:

| `source`                                       | Runs                                                                                           | Needs                                       |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `{"kind":"harness","harnessId":…}`             | the harness's own interactive command: its definition's `terminal` ([harnesses](harnesses.md)) | `sessions.start` for the folder and harness |
| `{"kind":"signIn","harnessId":…,"methodId":…}` | the program of one of the harness's terminal sign-in methods (`authMethods`)                   | `agents.login` for the harness              |
| `{"kind":"shell"}`                             | the person's login shell (`SHELL`, else `/bin/sh`)                                             | `terminals.shell` for the folder            |

Every program runs from its literal argv, never through a shell but the shell source's own, with
the base environment, the variables its harness's definition sets or passes, and
`TERM=xterm-256color`. A harness that can be opened this way says so in
`_ai.localix/harnesses/list` (`"terminal": true`); one that cannot, a sign-in method that is not a
terminal one, or a harness that has not said its methods yet (start it once), is refused with
`-32602` and the reason in `data`. The folder, `cwd`, is checked as a session's is: an absolute
path to a folder that exists and is not the daemon's own.

No built-in profile allows `terminals.shell`, the owner's neither: a shell does anything the person
can, so `access.toml` allows it by name for the devices that should have it.

```toml access
[devices.laptop]
profile = "owner"
allow = ["terminals.shell"]
```

## Opening one

The opener is attached at once. Output comes as `_ai.localix/terminals/output`, each chunk with
the `seq` of its first byte, counted from the terminal's first byte, and the bytes in base64:

```jsonl acp-v2
{"jsonrpc":"2.0","id":1,"method":"_ai.localix/terminals/open","params":{"source":{"kind":"shell"},"cwd":"/home/ana/shop","cols":120,"rows":32}}
{"jsonrpc":"2.0","id":1,"result":{"terminalId":"5f1c2a9e0b7d4c31-1"}}
{"jsonrpc":"2.0","method":"_ai.localix/terminals/output","params":{"terminalId":"5f1c2a9e0b7d4c31-1","seq":0,"data":"G1s/MjAwNGhhbmFAYm94IHNob3AgJSA="}}
{"jsonrpc":"2.0","id":2,"method":"_ai.localix/terminals/input","params":{"terminalId":"5f1c2a9e0b7d4c31-1","data":"bHMN"}}
{"jsonrpc":"2.0","id":2,"result":{}}
{"jsonrpc":"2.0","method":"_ai.localix/terminals/output","params":{"terminalId":"5f1c2a9e0b7d4c31-1","seq":23,"data":"bHMNClJFQURNRS5tZCAgc3JjDQo="}}
{"jsonrpc":"2.0","id":3,"method":"_ai.localix/terminals/resize","params":{"terminalId":"5f1c2a9e0b7d4c31-1","cols":80,"rows":24}}
{"jsonrpc":"2.0","id":3,"result":{}}
```

`input` takes at most 64 KiB at once; a size is 1 to 1000 cells each way, and the program is told
a new one as a terminal tells it (`SIGWINCH`).

## Attaching from another device

`_ai.localix/terminals/list` gives every open terminal the device may reach, oldest first, with
`cursor`, the `seq` its next byte will have. `attach` answers where the output it sends starts,
then sends the kept bytes from there, then the live output. The daemon keeps each terminal's last
256 KiB: `truncated` says the bytes from the cursor asked for (or from the first, with none) are
no longer all kept. A client that saw bytes up to some `seq` attaches again from there and misses
nothing that is still kept.

```jsonl acp-v2
{"jsonrpc":"2.0","id":7,"method":"_ai.localix/terminals/list","params":{}}
{"jsonrpc":"2.0","id":7,"result":{"terminals":[{"terminalId":"5f1c2a9e0b7d4c31-1","source":{"kind":"shell"},"cwd":"/home/ana/shop","cols":80,"rows":24,"cursor":43}]}}
{"jsonrpc":"2.0","id":8,"method":"_ai.localix/terminals/attach","params":{"terminalId":"5f1c2a9e0b7d4c31-1","cursor":23}}
{"jsonrpc":"2.0","id":8,"result":{"cursor":23,"truncated":false}}
{"jsonrpc":"2.0","method":"_ai.localix/terminals/output","params":{"terminalId":"5f1c2a9e0b7d4c31-1","seq":23,"data":"bHMNClJFQURNRS5tZCAgc3JjDQo="}}
```

`detach` stops what a connection hears; a connection that closes is detached, and the program
goes on. A device other than the opener reaches a terminal only while its grant allows what
opening it needed, read anew on each call and before each chunk is sent.

## The end, and closing

When the program ends, every attached connection hears `_ai.localix/terminals/exited` with its
exit `code`, or the `signal` that ended it. The terminal stays, ended, so its last output can
still be read, until a client closes it. `close` on a running terminal ends its program and every
process it started (SIGHUP, then SIGKILL after 3 s); the terminal goes once the program is gone.

```jsonl acp-v2
{"jsonrpc":"2.0","method":"_ai.localix/terminals/exited","params":{"terminalId":"5f1c2a9e0b7d4c31-1","code":0}}
{"jsonrpc":"2.0","id":9,"method":"_ai.localix/terminals/close","params":{"terminalId":"5f1c2a9e0b7d4c31-1"}}
{"jsonrpc":"2.0","id":9,"result":{}}
```

At most 16 terminals are open at once. Terminals live with the daemon: when it stops or restarts,
their programs are stopped with it.
