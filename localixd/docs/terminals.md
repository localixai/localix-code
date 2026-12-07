# Terminals

A terminal is a program the daemon runs in a pseudo-terminal of its own, on its machine, for its
clients. A client opens one, and any device that may reach it attaches, sees its screen, types
into it, scrolls it, resizes it and closes it. It keeps running when every client has gone, so a
phone can pick up a terminal a laptop opened. The daemon keeps each terminal's screen and history
itself, so every client sees the same one: it sends frames of styled text, never the program's
bytes, and takes keys, text and pastes, which it encodes as the program asked.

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
path to a folder that exists and is not the daemon's own. A `signIn` terminal may leave it out:
its program then runs in the home of the environment its harness starts with, so a client signs
in before it knows any folder. Every other source needs one.

A `signIn` terminal is how a client runs a harness's `terminal` sign-in method: the daemon starts
the harness's own program with the method's arguments, and a zero exit status is a sign-in made,
which `auth/status` then says. The client never learns the program's argv or environment.

No built-in profile allows `terminals.shell`, the owner's neither: a shell does anything the person
can, so `access.toml` allows it by name for the devices that should have it.

```toml access
[devices.laptop]
profile = "owner"
allow = ["terminals.shell"]
```

## Opening one

The opener is attached at once: after the answer it is sent `_ai.localix/terminals/frame`, the
whole screen (`full`), then a frame each time the screen changes, with only the rows that changed
since the previous frame that connection was sent.

```jsonl acp-v2
{"jsonrpc":"2.0","id":1,"method":"_ai.localix/terminals/open","params":{"source":{"kind":"shell"},"cwd":"/home/ana/shop","cols":40,"rows":3}}
{"jsonrpc":"2.0","id":1,"result":{"terminalId":"5f1c2a9e0b7d4c31-1"}}
{"jsonrpc":"2.0","method":"_ai.localix/terminals/frame","params":{"terminalId":"5f1c2a9e0b7d4c31-1","cols":40,"rows":3,"full":true,"lines":[{"y":0,"spans":[{"x":0,"text":"ana@box shop % "}]},{"y":1,"spans":[]},{"y":2,"spans":[]}],"styles":[],"cursor":{"x":15,"y":0,"shape":"block","blinking":true},"alternate":false,"scroll":{"total":3,"offset":0,"len":3},"colors":{"foreground":"#d8d8d8","background":"#101010"}}}
{"jsonrpc":"2.0","id":2,"method":"_ai.localix/terminals/input","params":{"terminalId":"5f1c2a9e0b7d4c31-1","events":[{"type":"text","text":"ls"},{"type":"key","code":"Enter"}]}}
{"jsonrpc":"2.0","id":2,"result":{}}
{"jsonrpc":"2.0","method":"_ai.localix/terminals/frame","params":{"terminalId":"5f1c2a9e0b7d4c31-1","cols":40,"rows":3,"full":false,"lines":[{"y":0,"spans":[{"x":0,"text":"ana@box shop % ls"}]},{"y":1,"spans":[{"x":0,"text":"README.md","style":0},{"x":11,"text":"src","style":1}]},{"y":2,"spans":[{"x":0,"text":"ana@box shop % "}]}],"styles":[{"bold":true},{"fg":"#5f87ff","bold":true}],"cursor":{"x":15,"y":2,"shape":"block","blinking":true},"alternate":false,"scroll":{"total":3,"offset":0,"len":3}}}
{"jsonrpc":"2.0","id":3,"method":"_ai.localix/terminals/resize","params":{"terminalId":"5f1c2a9e0b7d4c31-1","cols":80,"rows":24}}
{"jsonrpc":"2.0","id":3,"result":{}}
```

A size is 1 to 1000 cells each way, and the program is told a new one as a terminal tells it
(`SIGWINCH`).

### Frames

A frame says the terminal's size (`cols`, `rows`) and holds rows of the screen in `lines`: each
row's `y` from 0 at the top, and its text as `spans`, each from its first column `x`. A cell no
span covers is blank; a span with `wide` is one character two columns wide. A span's `style` is
its place in the frame's own `styles` (absent: the terminal's default look). A style names only
what differs from that look: `fg`, `bg` and `underlineColor` as `#rrggbb`, the flags `bold`,
`italic`, `faint`, `blink`, `inverse`, `invisible`, `strike` and `overline`, and `underline`
(`single`, `double`, `curly`, `dotted`, `dashed`; one a client does not know is drawn as
`single`).

When `full` is `true`, `lines` holds every row and the client draws the screen anew; otherwise it
holds only the rows that changed since this connection's previous frame, each drawn whole over the
one the client has. `cursor` is where the cursor is shown, with its `shape` (`block`, `bar`,
`underline`, `hollow`; one a client does not know is drawn as `block`) and whether it is
`blinking`; absent, it is hidden or out of view. `alternate` is `true` while a full-screen program
(an editor, a pager) shows its own screen, which has no history. `scroll` says where the rows shown
are in the terminal's history: `total` rows in all, the first one shown at `offset`, `len` rows
shown. `colors` is the terminal's own `foreground`, `background` and `cursor` colour, sent with a
full frame and when they change.

### Typing

`input` takes 1 to 256 events at once, sent to the program in their order and in the order the
calls arrive:

| `type`  | Carries                                                                   | The program gets                                   |
| ------- | ------------------------------------------------------------------------- | -------------------------------------------------- |
| `text`  | `text`, what was typed (up to 65536 characters)                           | the text, as typing                                |
| `paste` | `text`, what was pasted (up to 65536 characters)                          | the text, bracketed when the program asked for it  |
| `key`   | `code`, the key by its place; `text`, what it types; `mods`, those held   | the key as the program's keyboard mode encodes it  |

A key's `code` is the W3C `KeyboardEvent.code` (`KeyA`, `Enter`, `ArrowUp`, `F5`), the key's
place whatever the layout; its `text` is what it types with the person's layout and the modifiers
held, absent for a key that types nothing; `mods` holds `shift`, `ctrl`, `alt` and `meta` that are
held. The daemon knows what the program asked for (application cursor keys, bracketed paste, a
richer key protocol) and encodes each event for it, so a client sends the same events to any
program. Control-C:

```json localix TerminalInput
{"type":"key","code":"KeyC","text":"c","mods":{"ctrl":true}}
```

An event of a type the daemon does not know is refused with `-32602`, and so is input to a
terminal whose program has ended.

### Scrolling back

The daemon keeps the rows that scroll off the top. `scroll` moves the rows a terminal shows
through that history by `by` rows, negative toward older ones, stopping at either end; the frames
that follow show those rows, and their `scroll` says where they are. The place in the history is
the terminal's, like its screen: every client viewing it is sent the same rows.

```jsonl acp-v2
{"jsonrpc":"2.0","id":4,"method":"_ai.localix/terminals/scroll","params":{"terminalId":"5f1c2a9e0b7d4c31-1","by":-10}}
{"jsonrpc":"2.0","id":4,"result":{}}
```

## Attaching from another device

`_ai.localix/terminals/list` gives every open terminal the device may reach, oldest first.
`attach` answers, then sends the connection a full frame of the screen as the daemon keeps it, and
from then on a frame as it changes. Nothing is lost by attaching late or again: the screen is
the daemon's, and a full frame always brings a client up to it.

```jsonl acp-v2
{"jsonrpc":"2.0","id":7,"method":"_ai.localix/terminals/list","params":{}}
{"jsonrpc":"2.0","id":7,"result":{"terminals":[{"terminalId":"5f1c2a9e0b7d4c31-1","source":{"kind":"shell"},"cwd":"/home/ana/shop","cols":80,"rows":24}]}}
{"jsonrpc":"2.0","id":8,"method":"_ai.localix/terminals/attach","params":{"terminalId":"5f1c2a9e0b7d4c31-1"}}
{"jsonrpc":"2.0","id":8,"result":{}}
```

`detach` stops what a connection hears; a connection that closes is detached, and the program
goes on. A device other than the opener reaches a terminal only while its grant allows what
opening it needed, read anew on each call and before each frame is sent.

## The end, and closing

When the program ends, every attached connection hears `_ai.localix/terminals/exited` with its
exit `code`, or the `signal` that ended it, after its last frame. The terminal stays, ended, so
its last screen can still be seen, until a client closes it. `close` on a running terminal ends its program and every
process it started (SIGHUP, then SIGKILL after 3 s); the terminal goes once the program is gone.

```jsonl acp-v2
{"jsonrpc":"2.0","method":"_ai.localix/terminals/exited","params":{"terminalId":"5f1c2a9e0b7d4c31-1","code":0}}
{"jsonrpc":"2.0","id":9,"method":"_ai.localix/terminals/close","params":{"terminalId":"5f1c2a9e0b7d4c31-1"}}
{"jsonrpc":"2.0","id":9,"result":{}}
```

At most 16 terminals are open at once. Terminals live with the daemon: when it stops or restarts,
their programs are stopped with it.
