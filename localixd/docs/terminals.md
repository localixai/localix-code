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
since the previous frame that connection was sent. Output is gathered for at most 16 ms before a
frame goes, so a program that writes fast is drawn at most once a frame; what a person does is
drawn at once: a frame follows `input`, `scroll` and `resize` without waiting, and so does the
program's first output after input (the echo of a key), unless the program holds its screen back
while it draws (synchronized output), when the frame waits for it as long as any other.

```jsonl acp-v2
{"jsonrpc":"2.0","id":1,"method":"_ai.localix/terminals/open","params":{"source":{"kind":"shell"},"cwd":"/home/ana/shop","cols":40,"rows":3}}
{"jsonrpc":"2.0","id":1,"result":{"terminalId":"5f1c2a9e0b7d4c31-1"}}
{"jsonrpc":"2.0","method":"_ai.localix/terminals/frame","params":{"terminalId":"5f1c2a9e0b7d4c31-1","cols":40,"rows":3,"full":true,"lines":[{"id":1,"y":0,"spans":[{"x":0,"text":"ana@box shop % "}]},{"id":2,"y":1,"spans":[]},{"id":3,"y":2,"spans":[]}],"styles":[],"cursor":{"x":15,"y":0,"shape":"block","blinking":true},"alternate":false,"scroll":{"total":3,"offset":0,"len":3},"colors":{"foreground":"#d8d8d8","background":"#101010"}}}
{"jsonrpc":"2.0","id":2,"method":"_ai.localix/terminals/input","params":{"terminalId":"5f1c2a9e0b7d4c31-1","events":[{"type":"text","text":"ls"},{"type":"key","code":"Enter"}]}}
{"jsonrpc":"2.0","id":2,"result":{}}
{"jsonrpc":"2.0","method":"_ai.localix/terminals/frame","params":{"terminalId":"5f1c2a9e0b7d4c31-1","cols":40,"rows":3,"full":false,"lines":[{"id":1,"y":0,"spans":[{"x":0,"text":"ana@box shop % ls"}]},{"id":2,"y":1,"spans":[{"x":0,"text":"README.md","style":0},{"x":11,"text":"src","style":1}]},{"id":3,"y":2,"spans":[{"x":0,"text":"ana@box shop % "}]}],"styles":[{"bold":true},{"fg":"#5f87ff","bold":true}],"cursor":{"x":15,"y":2,"shape":"block","blinking":true},"alternate":false,"scroll":{"total":3,"offset":0,"len":3}}}
{"jsonrpc":"2.0","id":3,"method":"_ai.localix/terminals/resize","params":{"terminalId":"5f1c2a9e0b7d4c31-1","cols":80,"rows":24}}
{"jsonrpc":"2.0","id":3,"result":{}}
```

A size is 1 to 1000 cells each way, and the program is told a new one as a terminal tells it
(`SIGWINCH`).

### Frames

A frame says the terminal's size (`cols`, `rows`) and holds rows of the screen in `lines`: each
row's `y` from 0 at the top, its `id`, and its text as `spans`, each from its first column `x`. A
row keeps its `id` while it is the same row of the terminal, also as it scrolls up the screen and
into the history, and a row never seen before gets one no row of that terminal had; a client that
caches rows (their text laid out, their glyphs) keys them by it. `wrapped` says the row's text
goes on in the next row (a long line the terminal wrapped, so a copy joins the two), and
`selected` the columns `from` to `to` that are selected in it. A cell no span covers is blank; a
span with `wide` is one character two columns wide, one with `cluster` one cell of several code
points (a letter with its marks, an emoji sequence). A span's `style` is its place in the frame's
own `styles` (absent: the terminal's default look). A style names only what differs from that
look: `fg`, `bg` and `underlineColor` as `#rrggbb`, with `fgIndex` and `underlineColorIndex`, the
palette entry (0 to 255) a colour was chosen by, for a client that draws the palette in its own
theme; the flags `bold`, `italic`, `faint`, `blink`, `inverse`, `invisible`, `strike` and
`overline`; and `underline` (`single`, `double`, `curly`, `dotted`, `dashed`; one a client does
not know is drawn as `single`).

When `full` is `true`, `lines` holds every row and the client draws the screen anew; otherwise it
holds only the rows that changed since this connection's previous frame, each drawn whole over the
one the client has. `cursor` is where the cursor is shown, with its `shape` (`block`, `bar`,
`underline`, `hollow`; one a client does not know is drawn as `block`) and whether it is
`blinking`, and `wideTail` when it stands on the second column of a wide character; absent, it is
hidden or out of view. `alternate` is `true` while a full-screen program (an editor, a pager)
shows its own screen, which has no history. `mouseTaken` is `true` while the program reads the
mouse, so the client sends it the pointer ([Typing](#typing)) instead of selecting. `scroll` says
where the rows shown are in the terminal's history: `total` rows in all, the first one shown at
`offset`, `len` rows shown. `colors` is the terminal's own `foreground`, `background` and `cursor`
colour, with its whole `palette` of 256 colours as the program set them, sent with a full frame
and when they change. `matches` are the stretches of text on screen that a search found, each a
row `y` and its columns `from` to `to`, and `current` the one the search is on. `ended` says how
the program ended (its `code` or `signal`), on a full frame once it has, so a client that attaches
to an ended terminal knows it from the frame; one attached before hears `exited`.

### Typing

`input` takes 1 to 256 events at once, sent to the program in their order and in the order the
calls arrive:

| `type`  | Carries                                                                   | The program gets                                   |
| ------- | ------------------------------------------------------------------------- | -------------------------------------------------- |
| `text`  | `text`, what was typed (up to 65536 characters)                           | the text, as typing                                |
| `paste` | `text`, what was pasted (up to 65536 characters)                          | the text, bracketed when the program asked for it  |
| `key`   | `code`, the key by its place; `text`, what it types; `mods`, those held; `optionMeta` | the key as the program's keyboard mode encodes it  |
| `mouse` | `action` (`press`, `release`, `move`), `button` (`left`, `middle`, `right`), the cell `x`, `y`; `mods` | the pointer as the program's mouse mode reports it, when it reads the mouse |
| `wheel` | `by` rows (negative toward older ones, -1000 to 1000), the cell `x`, `y`; `mods` | wheel presses when it reads the mouse; arrow keys in a full-screen program that asked; else the view scrolls |
| `focus` | `on`, whether the client's view of the terminal has the keyboard          | a focus report, when it asked for them             |

A key's `code` is the W3C `KeyboardEvent.code` (`KeyA`, `Enter`, `ArrowUp`, `F5`), the key's
place whatever the layout; its `text` is what it types with the person's layout and the modifiers
held, absent for a key that types nothing; `mods` holds `shift`, `ctrl`, `alt` and `meta` that are
held. The daemon knows what the program asked for (application cursor keys, bracketed paste, a
richer key protocol) and encodes each event for it, so a client sends the same events to any
program. Control-C:

```json localix TerminalInput
{"type":"key","code":"KeyC","text":"c","mods":{"ctrl":true}}
```

`optionMeta` set to `true` on a key makes Alt (Option on a Mac) send Escape before the key, as a
terminal whose Option key is Meta does; absent or `false`, the key's `text` is what the layout made
of it. The pointer is said in cells, so a client sends the cell under it and never pixels. A
`mouse` or `wheel` event with Alt held is the person's, not the program's: a mouse event then does
nothing, and a wheel does what it does for a program that does not read the mouse. A `mouse` event the program does not read does nothing either:
selecting is the client's call, not the pointer's. A press is followed by moves the program reads as
a drag until its release. A wheel the program does not read scrolls the terminal as `scroll` does;
typing (`text`, `paste`, `key`) brings the view back to the bottom.

```json localix TerminalInput
{"type":"mouse","action":"press","button":"left","x":3,"y":1}
```

An event of a type the daemon does not know is refused with `-32602`, and so is input to a
terminal whose program has ended.

### Scrolling back

The daemon keeps the rows that scroll off the top. Each connection viewing a terminal has its own
place in that history, so a phone reading back moves nothing on a laptop's screen. `scroll` moves
the rows a connection is shown by `by` rows, negative toward older ones, stopping at either end;
`scrollTo` shows it the history's `row` first (0 is the oldest kept, as a frame's `scroll.offset`
counts), or the screen again when `row` is left out. A connection shown older rows stays on them
as output goes on, its first row pinned to that row, until it scrolls back to the screen, types,
or the row goes with the oldest history; then it follows the screen again. The frames that follow
show its rows, and their `scroll` says where they are.

```jsonl acp-v2
{"jsonrpc":"2.0","id":4,"method":"_ai.localix/terminals/scroll","params":{"terminalId":"5f1c2a9e0b7d4c31-1","by":-10}}
{"jsonrpc":"2.0","id":4,"result":{}}
{"jsonrpc":"2.0","id":5,"method":"_ai.localix/terminals/scrollTo","params":{"terminalId":"5f1c2a9e0b7d4c31-1"}}
{"jsonrpc":"2.0","id":5,"result":{}}
```

### Selecting, copying, finding, links

A connection's selection and find are its own too, and so are the cells they name: a column `x`
and a row `y` of the rows it is shown. A cell outside them is refused with `-32602`, and so is
any of these calls from a connection that does not view the terminal (attach first).

`select` takes one `action`: `start` at a cell (a press), `extend` its end to a cell (a drag; its
start kept), the `word` or the `line` at a cell (a double or triple click; a line that wrapped is
one line), `all` of the history and screen, or `clear`. A selection is pinned to its cells as
output scrolls them; the rows it covers carry `selected` in that connection's frames, and a frame
follows at once. `copy` answers the selected `text` as it is copied: a wrapped line joined, the
blanks a row ends with left out; `text` is absent when nothing is selected. The daemon never
writes the person's clipboard: the client does, with what `copy` answered.

```jsonl acp-v2
{"jsonrpc":"2.0","id":6,"method":"_ai.localix/terminals/select","params":{"terminalId":"5f1c2a9e0b7d4c31-1","select":{"action":"word","x":2,"y":1}}}
{"jsonrpc":"2.0","id":6,"result":{}}
{"jsonrpc":"2.0","id":7,"method":"_ai.localix/terminals/copy","params":{"terminalId":"5f1c2a9e0b7d4c31-1"}}
{"jsonrpc":"2.0","id":7,"result":{"text":"README.md"}}
```

`find` takes one step: a `query` looks for `text` (1 to 1024 characters) in the history and the
screen, case folded in every script unless `case` is `true` (Straße finds STRASSE), and makes the
newest match current; `next` goes up to the one before, toward older output, and `previous` down,
each around the ends; `close` ends the find. It answers where the find is, the current match
counted from the top from 1 (`at`, 0 for none) and how many there are (`total`); the view moves to
show the current match when it is out of view, and that connection's frames carry the matches in
view (`matches`) and the current one (`current`). Output that comes later is looked in again, and
the current match stays the one it was.

```jsonl acp-v2
{"jsonrpc":"2.0","id":8,"method":"_ai.localix/terminals/find","params":{"terminalId":"5f1c2a9e0b7d4c31-1","find":{"type":"query","text":"src"}}}
{"jsonrpc":"2.0","id":8,"result":{"at":1,"total":1}}
```

`linkAt` answers what a cell links to, as `uri`: the address a program gave its text (OSC 8), or
an address or a path written in the cell's line; `uri` is absent when it links to nothing. The
daemon opens nothing: the client decides what to do with it.

```jsonl acp-v2
{"jsonrpc":"2.0","id":9,"method":"_ai.localix/terminals/linkAt","params":{"terminalId":"5f1c2a9e0b7d4c31-1","x":4,"y":1}}
{"jsonrpc":"2.0","id":9,"result":{"uri":"README.md"}}
```

These calls need what attaching needs: the terminal's own need for a device other than the one
that opened it, read anew on each call. They show that device nothing it could not see by
attaching and scrolling.

## Attaching from another device

`_ai.localix/terminals/list` gives every open terminal the device may reach, oldest first.
`attach` answers, then sends the connection a full frame of the screen as the daemon keeps it, and
from then on a frame as it changes. Nothing is lost by attaching late or again: the screen is
the daemon's, and a full frame always brings a client up to it.

```jsonl acp-v2
{"jsonrpc":"2.0","id":10,"method":"_ai.localix/terminals/list","params":{}}
{"jsonrpc":"2.0","id":10,"result":{"terminals":[{"terminalId":"5f1c2a9e0b7d4c31-1","source":{"kind":"shell"},"cwd":"/home/ana/shop","cols":80,"rows":24}]}}
{"jsonrpc":"2.0","id":11,"method":"_ai.localix/terminals/attach","params":{"terminalId":"5f1c2a9e0b7d4c31-1"}}
{"jsonrpc":"2.0","id":11,"result":{}}
```

`detach` stops what a connection hears, and its view, selection and find go with it; a
connection that closes is detached, and the program goes on. Attaching again while viewing keeps
them. A device other than the opener reaches a terminal only while its grant allows what
opening it needed, read anew on each call and before each frame is sent.

## The end, and closing

When the program ends, every attached connection hears `_ai.localix/terminals/exited` with its
exit `code`, or the `signal` that ended it, after its last frame. The terminal stays, ended, so
its last screen can still be seen, until a client closes it. `close` on a running terminal ends its program and every
process it started (SIGHUP, then SIGKILL after 3 s); the terminal goes once the program is gone.

```jsonl acp-v2
{"jsonrpc":"2.0","method":"_ai.localix/terminals/exited","params":{"terminalId":"5f1c2a9e0b7d4c31-1","code":0}}
{"jsonrpc":"2.0","id":12,"method":"_ai.localix/terminals/close","params":{"terminalId":"5f1c2a9e0b7d4c31-1"}}
{"jsonrpc":"2.0","id":12,"result":{}}
```

At most 16 terminals are open at once. Terminals live with the daemon: when it stops or restarts,
their programs are stopped with it.
