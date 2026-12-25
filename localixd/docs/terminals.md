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
| `{"kind":"shell"}`                             | the person's login shell (`SHELL`, else the system's default, [running](running.md)), marked ([The shell's marks](#the-shells-marks)) | `terminals.shell` for the folder            |
| `{"kind":"shell","command":…}`                 | a command line, as the system's plain shell runs one (`/bin/sh -c`, `cmd.exe /D /S /C` on Windows), unmarked | `terminals.shell` for the folder            |

Every program runs from its literal argv, never through a shell but the shell source's own, with
the base environment and the variables its harness's definition sets or passes. A `command` is
one line of at most 64 KiB, not blank. A `shell` terminal may be given its whole environment
instead, `env`: a list of `{"name","value"}`, at most 1024 variables and 1 MiB of names and values
in all, each name not empty and without `=` or NUL, each value without NUL (a name given twice
takes its last value); anything else, or `env` for another source, is `-32602`. Its program then
has exactly those variables, and the person's shell its marks' over them. Every terminal's
program then gets the terminal's own variables on top, as a terminal sets them: `TERM=xterm-256color`,
`COLORTERM=truecolor`, `CLICOLOR=1`, `TERM_PROGRAM=localixd` and `TERM_PROGRAM_VERSION` (the
daemon's version), with `NO_COLOR`, `FORCE_COLOR` and `CLICOLOR_FORCE` taken out, since a
pseudo-terminal shows colour; and, on macOS, `LANG=en_US.UTF-8` when none of `LC_ALL`, `LC_CTYPE`
and `LANG` is set, since an app started from the Finder has none and a program would read text as
ASCII. `env` is never told back: `list` gives the source alone.

```json localix TerminalsOpenParams
{"source":{"kind":"shell","command":"make test"},"cwd":"/home/ana/shop","cols":80,"rows":24,"env":[{"name":"PATH","value":"/usr/bin:/bin"},{"name":"HOME","value":"/home/ana"},{"name":"CI","value":"1"}]}
```

A harness that can be opened this way says so in
`_ai.localix/harnesses/list` (`"terminal": true`); one that cannot, a sign-in method that is not a
terminal one, or a harness that has not said its methods yet (start it once), is refused with
`-32602` and the reason in `data`. The folder, `cwd`, is checked as a session's is: an absolute
path to a folder that exists and is not the daemon's own. A `signIn` terminal may leave it out:
its program then runs in the home of the environment its harness starts with, so a client signs
in before it knows any folder. Every other source needs one.

A `signIn` terminal is how a client runs a harness's `terminal` sign-in method: the daemon starts
the harness's own program with the method's arguments, and a zero exit status is a sign-in made,
which `auth/status` then says. The client never learns the program's argv or environment. It
may name the way the program signs in (`flow`, one of the method's `flows`), or leave it to the
daemon, which picks by where the client is ([protocol](protocol.md#signing-a-harness-in)). A
sign-in's terminal is the opening connection's alone: no other connection, whatever its device
may do, lists it, attaches, reads or types into it, and it ends when that connection goes.

A shell does anything the person can. The person at this machine, `local` (the daemon's socket,
which only their own programs reach), may open one while `access.toml` does not list `local`. No
built-in profile allows `terminals.shell`, the owner's neither, so `access.toml` allows it by name
for every other device that should have it, and for `local` once the file lists it.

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
(`SIGWINCH`). `resize` may also say the size of one cell in pixels, `cellWidth` and
`cellHeight` (1 to 1000 each; one without the other is not used), and the program is then told
the screen's size in pixels too, as a program that draws pictures needs; the last cell size said
is kept for the resizes that follow without one.

```json localix TerminalsResizeParams
{"terminalId":"5f1c2a9e0b7d4c31-1","cols":100,"rows":30,"cellWidth":8,"cellHeight":17}
```

`restore` on `open` is text a client kept of the terminal it stands in for (the screen of one the
app had before it was restarted): at most 1 MiB, its control characters taken out, it is drawn
faint at the top of the new screen before the program writes anything, its lines going to the
history as the program's output scrolls them up. It is the client's own text: the daemon does not
keep it, and the program never reads it.

```json localix TerminalsOpenParams
{"source":{"kind":"shell"},"cwd":"/home/ana/shop","cols":80,"rows":24,"restore":"$ make test\r\nok: 42 passed"}
```

`clear` empties a terminal's history, the rows above its screen, and leaves the screen as it is;
every connection viewing it is sent a full frame. It needs what typing needs.

```jsonl acp-v2
{"jsonrpc":"2.0","id":6,"method":"_ai.localix/terminals/clear","params":{"terminalId":"5f1c2a9e0b7d4c31-1"}}
{"jsonrpc":"2.0","id":6,"result":{}}
```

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
look: `fg`, `bg` and `underlineColor` as `#rrggbb`, with `fgIndex`, `bgIndex` and `underlineColorIndex`, the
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
row `y` and its columns `from` to `to`, `current` the one the search is on, and `found` where it
is: the current match from 1 (`at`, 0 for none) and how many there are (`total`). `ended` says how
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

`select` takes one `action`: `start` at a cell (a press), `block` at a cell (a press with Option
and Command held: the selection is the columns between its two corners, in every row between
them), `extend` its end to a cell (a drag; its start and its kind kept), the `word` or the `line`
at a cell (a double or triple click; a line that wrapped is one line), `all` of the history and
screen, or `clear`. A selection is pinned to its cells as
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
view (`matches`) and the current one (`current`), and every frame of it says where the find is
(`found`, the same `at` and `total`). Output that comes later is looked in again, the current
match stays the one it was, and the next frame carries the new count: a client shows it without
asking.

```jsonl acp-v2
{"jsonrpc":"2.0","id":8,"method":"_ai.localix/terminals/find","params":{"terminalId":"5f1c2a9e0b7d4c31-1","find":{"type":"query","text":"src"}}}
{"jsonrpc":"2.0","id":8,"result":{"at":1,"total":1}}
```

`linkAt` answers what a cell links to, as `uri`: the address a program gave its text (OSC 8), or
an address or a path written in the cell's line; `uri` is absent when it links to nothing. With
it, `stretches` are the columns `from` to `to` of each row `y` shown that the link covers, so a
client underlines the whole link and not the one cell. The
daemon opens nothing: the client decides what to do with it.

```jsonl acp-v2
{"jsonrpc":"2.0","id":9,"method":"_ai.localix/terminals/linkAt","params":{"terminalId":"5f1c2a9e0b7d4c31-1","x":4,"y":1}}
{"jsonrpc":"2.0","id":9,"result":{"uri":"README.md","stretches":[{"y":1,"from":0,"to":8}]}}
```

These calls need what attaching needs ([Attaching from another device](#attaching-from-another-device)):
the terminal's own need, read anew on each call (a sign-in's terminal: the connection that opened
it). They show a device nothing it could not see by attaching and scrolling.

## What a program says

Besides its screen, a program tells its terminal things a client shows elsewhere: a title for its
tab, the folder it is in, a bell, a note for the desktop, its status, and, in a shell, where each
command starts and ends. Each is a notification of its own to every connection that views the
terminal and may reach it now, as its frames are. On Windows the title a console gives itself
(its program's path) is not sent: only a title the program sets.

| Notification                     | Carries                                     | From the program's                                  |
| -------------------------------- | ------------------------------------------- | --------------------------------------------------- |
| `_ai.localix/terminals/title`    | `title`, empty when it has none             | window title (OSC 0 and 2)                          |
| `_ai.localix/terminals/folder`   | `folder`, an absolute path; absent when unknown | working folder (OSC 7, `file://host/path`)      |
| `_ai.localix/terminals/bell`     | nothing more                                | bell (BEL)                                          |
| `_ai.localix/terminals/notice`   | `body`, and its `title` when it gave one    | desktop note (OSC 9, OSC 777 `notify`)              |
| `_ai.localix/terminals/status`   | `status`, every status it reports now       | status reports (OSC 7501)                           |
| `_ai.localix/terminals/step`     | `step`: `prompt`, `commandStarted`, `commandEnded` with its `exit` | shell marks (OSC 133)    |
| `_ai.localix/terminals/clipboard`| `text` to copy                              | clipboard write (OSC 52)                            |

```jsonl acp-v2
{"jsonrpc":"2.0","method":"_ai.localix/terminals/title","params":{"terminalId":"5f1c2a9e0b7d4c31-1","title":"vim README.md"}}
{"jsonrpc":"2.0","method":"_ai.localix/terminals/step","params":{"terminalId":"5f1c2a9e0b7d4c31-1","step":"commandEnded","exit":0}}
```

The words are the program's: control characters become spaces, each string is at most 1024
characters, and at most 256 things are kept from one read of its output. A title or a folder is
told when it changes; a reset of the terminal clears both and the status. A client shows them as
text and acts on none.

A status is one of a program's records, each by its `id` (absent for the program's one record; an
`id` with `/` is part of the record before it): its `state` (`idle`, `working`, `done`, `blocked`,
`error`), what a `blocked` one `needs` (`permission`, `question`, `auth`), its `progress` from 0 to
100, the `app` that reports it, a `title` and a `message`. Every `status` notification holds them
all, the program's first; at most 64 are kept. What was at work or waiting (`working`, `blocked`)
is over at the shell's next prompt and when the program ends; what was `done` or failed (`error`)
is read once a client types into the terminal or its view gains the keyboard.

A copy for the clipboard goes to one connection alone: the one whose view has the keyboard, its
last `focus` input `on`. With no view in focus it goes nowhere, so a program never writes the
clipboard of a device the person is not at; the daemon never writes one itself.

### The process in front

The daemon also says which process is in front of a terminal: the leader of the group its
terminal gives the keyboard to, the shell at its prompt, the command it runs, a full-screen
program. `_ai.localix/terminals/foreground` carries it as `foreground`: its `pid`, its `argv` (at
most 64 arguments of at most 1024 bytes each; empty when the system would not say them) and its
`cwd` when the system says it. This is read from the system, never from what the program writes:
a moment (100 ms) after the terminal's output, so a command that prints nothing is seen once
the line that started it was echoed, and at most once in that moment for one that prints without
end. It is told when the process, its arguments or its folder are other than last told; a
terminal whose program has ended has none.

```jsonl acp-v2
{"jsonrpc":"2.0","method":"_ai.localix/terminals/foreground","params":{"terminalId":"5f1c2a9e0b7d4c31-1","foreground":{"pid":4120,"argv":["vim","README.md"],"cwd":"/home/ana/shop"}}}
```

A terminal also says when its program reads a line it does not show, as a password prompt does
(the terminal's echo off while it reads by lines): `_ai.localix/terminals/secret` with `reading`
`true`, then `false` once it shows what is typed again or ends, so a client can mask what it sends
or hold back what it would type for the person. This too is read from the system, after the
program's output, and told only when it changes; it is told to every connection viewing the
terminal, as its frames are. It is read after output, so a password typed is still `reading`
until the program writes again. On Windows the system does not say how a console takes typing:
`secret` is never told there, and a `settled` wait never ends as `asking`.

```jsonl acp-v2
{"jsonrpc":"2.0","method":"_ai.localix/terminals/secret","params":{"terminalId":"5f1c2a9e0b7d4c31-1","reading":true}}
```

`list` gives each terminal's `title`, `folder`, `status` and `foreground` as they are, and
`secret: true` while its program reads unseen, so a client that attaches late knows them before
the next change.

`ofProcess` answers which terminal a process runs in: the terminal whose program is the process
or one of its parents, up to 64 generations up, the nearest first, among those the caller may
reach; `{}` when none is. A program run in a terminal (an agent's tool, a helper an editor
starts) finds its own terminal so, from its own `pid`.

```jsonl acp-v2
{"jsonrpc":"2.0","id":7,"method":"_ai.localix/terminals/ofProcess","params":{"pid":4180}}
{"jsonrpc":"2.0","id":7,"result":{"terminalId":"5f1c2a9e0b7d4c31-1"}}
```

### The shell's marks

A `shell` terminal of zsh or bash says its steps without the person setting anything up: the
daemon starts it with a small start file of its own, from its folder (`shell/zsh`, `shell/bash`,
0700, its files 0600), which reads the person's own start files first and then marks the prompt,
the command's start, its end with the exit status, and the folder (OSC 133, OSC 7). zsh is started
as a login shell with `ZDOTDIR` pointing there (the person's own `ZDOTDIR` is kept and restored),
bash with `--rcfile`. Nothing is written into the person's home. Any other shell starts as it is,
as a login shell, and says only what it says itself.

## Reading without viewing

An agent's tool, or any client, reads a terminal without attaching to it. `text` answers its
text: the rows on its screen (`from` absent or `screen`), or the last `lines` rows of its history
and screen together (`from: "history"`, `lines` 1 to 10,000, absent 1000), a line per row, blanks
at the ends of rows and blank rows at the end left out. At most 1 MiB comes back: past it, the
newest whole lines that fit, and `cut` is `true`. `snapshot` answers the whole screen as one full
`frame`, as `attach` sends it first: at the bottom of the history, nothing selected, no find's
marks. Neither attaches the caller, and neither moves the place, selection or find of a
connection that views the terminal.

`wait` waits, at most `timeoutMs` (1 to 600,000), for something to happen in it, and answers
`met`. `for` is a `text` on its screen (case counts, a row that wraps joined to the next; looked
for after each read of the program's output, and met at once when it shows already), the shell's
next `prompt`, the end of its next command (`commandEnded`, with the command's exit status as
`exit`), both by [the shell's marks](#the-shells-marks), or the program's end (`exited`, with its
exit code as `exit`, met at once when it has ended). `met` is `false` when the time runs out, or
when the program ends, or the terminal is closed, before it comes. A terminal holds at most 64
waits at once: one more is `-32602`. A connection that goes away is answered nothing, and its
waits go. An agent types a command, waits for `commandEnded`, then reads the `text`:

```jsonl acp-v2
{"jsonrpc":"2.0","id":13,"method":"_ai.localix/terminals/wait","params":{"terminalId":"5f1c2a9e0b7d4c31-1","for":{"kind":"commandEnded"},"timeoutMs":60000}}
{"jsonrpc":"2.0","id":13,"result":{"met":true,"exit":0}}
{"jsonrpc":"2.0","id":14,"method":"_ai.localix/terminals/text","params":{"terminalId":"5f1c2a9e0b7d4c31-1","from":"history","lines":50}}
{"jsonrpc":"2.0","id":14,"result":{"text":"$ make test\nok: 42 passed\n$"}}
```

An agent that typed into a terminal and does not know what will come waits for it to `settle`:
`{"kind":"settled"}` ends when the program is done with what it was given, with no sleep of a
fixed length. Its answer says why it ended, `until`, the first of these, weighed in this order
each time the terminal's output, its shell's marks or how it takes typing change, and at the one
moment the time alone could end it:

| `until`    | When                                                                                         |
| ---------- | -------------------------------------------------------------------------------------------- |
| `matched`  | its `text` shows more times than when the wait began                                         |
| `exited`   | the program ended (or the terminal is closed), with its exit code as `exit`                 |
| `finished` | the shell said a command ended and has started none for 40 ms after: its `exit`, and `tookMs`, how long the command ran |
| `asking`   | the program reads a line it does not show (a password), once the output has been still for 400 ms |
| `settled`  | with no `text`: the output still for 400 ms after it changed; a command at work still for 400 ms when it reads each key (an editor, a prompt of its own) or 3 s when it reads whole lines (it may be asking a question); or no output at all for 1.5 s |
| `running`  | with no `text`, the time ran out while a command is at work                                  |
| `deadline` | the time ran out; or, with no `text`, output still coming after 1.5 s                        |

`met` is `true` for `matched`, `false` for `running` and `deadline`, and for the rest `true`
only when no `text` was named: the program is done with what it was given, but what was looked
for did not come.

`text` is counted on the screen, so one that shows already is met only when it shows once more.
`afterInput: true` counts it as it was when a client last typed, the input's own echo with it:
a reply to what the agent just typed that showed before the wait began still meets it. The
commands ended are counted from the last input too, when a client typed since a `settled` wait
last took it (one kept, or answered by what it counted; one refused takes nothing), so a quick
command is not missed. The last input is any client's, the person's at another device too. The
screen as it was at an input is kept only on a terminal a `settled` wait was asked of before, so
typing into one no agent waits on costs nothing; on another, `afterInput` counts from the input
while no output came after it, and from when the wait began once some did. A command at work is one the shell's marks said
started and did not say ended; a shell without marks has none, and its output settles by the
times alone. `wait` times out at `timeoutMs` as every wait does.

```jsonl acp-v2
{"jsonrpc":"2.0","id":15,"method":"_ai.localix/terminals/input","params":{"terminalId":"5f1c2a9e0b7d4c31-1","events":[{"type":"text","text":"npm init"},{"type":"key","code":"Enter"}]}}
{"jsonrpc":"2.0","id":15,"result":{}}
{"jsonrpc":"2.0","id":16,"method":"_ai.localix/terminals/wait","params":{"terminalId":"5f1c2a9e0b7d4c31-1","for":{"kind":"settled","text":"package name:","afterInput":true},"timeoutMs":30000}}
{"jsonrpc":"2.0","id":16,"result":{"met":true,"until":"matched"}}
{"jsonrpc":"2.0","id":17,"method":"_ai.localix/terminals/wait","params":{"terminalId":"5f1c2a9e0b7d4c31-1","for":{"kind":"settled"},"timeoutMs":60000}}
{"jsonrpc":"2.0","id":17,"result":{"met":true,"exit":0,"until":"finished","tookMs":2310}}
```

These need what attaching needs, as the view's calls do.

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
them. A device reaches a terminal only while its grant allows what opening it needed, read anew on
each call and before each frame is sent. The device that opened it keeps it while its grant asks
for that too, as a manager let it open it. Once its grant denies it (the capability, or the
terminal's folder or agent), a shell or a sign-in it opened closes, and an agent's program goes on
for the devices that may reach it, while its opener is refused as any other (`-32003`), an ended
terminal's last screen included. A `wait` a device has open on a terminal then is refused the same
way, at once.

## The end, and closing

When the program ends, every attached connection hears `_ai.localix/terminals/exited` with its
exit `code`, or the `signal` that ended it, after its last frame. The terminal stays, ended, so
its last screen can still be seen, until a client closes it. `close` on a running terminal ends its program and every
process it started (SIGHUP, then SIGKILL after 3 s); the terminal goes once the program is gone,
and `exited` then says `closed: true` with no code or signal: the end was asked for, so the
program's code (the signal's echo, such as 129) is not news (a sign-in the person cancelled is
closed so).

```jsonl acp-v2
{"jsonrpc":"2.0","method":"_ai.localix/terminals/exited","params":{"terminalId":"5f1c2a9e0b7d4c31-1","code":0}}
{"jsonrpc":"2.0","id":12,"method":"_ai.localix/terminals/close","params":{"terminalId":"5f1c2a9e0b7d4c31-1"}}
{"jsonrpc":"2.0","id":12,"result":{}}
```

At most 16 terminals run at once, those being opened or closed counted, and each keeps 10,000
rows of history (at most 16 MiB of it); `daemon.toml`'s `[terminals]` changes both
([running](running.md)). A terminal whose program ended holds no place: when a new one needs its
place, the oldest ended one is let go of, and those who hear of it are told `exited` with
`closed: true`, as for a close. With as many running as may run, `open` is refused with the
daemon's own code, `-32015`, how many may run (`most`) and why (`reason`), so a client can say
what to do: close one. Terminals live with the daemon: when it stops or restarts, their programs
are stopped with it. An update waits for them ([running](running.md)).

```jsonl acp-v2
{"jsonrpc":"2.0","id":13,"method":"_ai.localix/terminals/open","params":{"source":{"kind":"shell"},"cwd":"/home/ana/shop","cols":40,"rows":3}}
{"jsonrpc":"2.0","id":13,"error":{"code":-32015,"message":"as many terminals run as may run at once","data":{"most":16,"reason":"at most 16 terminals may run at once: close one, then open another"}}}
```
