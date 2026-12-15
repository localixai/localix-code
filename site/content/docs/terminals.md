# Terminals

A terminal is a real shell on a PTY, run by localixd on the machine. A coding agent you type into one is a program like any other: the app starts, names and resumes none. In a terminal, agents stay the command-line programs their makers ship, with their own commands, sign-in and updates.

## How a terminal is shown

A terminal's screen is kept by localixd, with its history, as a terminal draws it: the lines a program draws a box with, wide characters, the lines wrapped again after a resize. So it works the same whether localixd runs on this Mac or on another machine, and every device that opens the project shows the same terminals. Agents read it and wait on it. The window draws it from the frames localixd sends, in your theme, code font and size, and its grid follows its pane.

Drag to select, double-click a word, triple-click a line; the wheel and the trackpad scroll the history. A right click offers Copy, Paste, Select All and Clear. A program that takes the mouse (an editor, tmux with `mouse on`) gets it. An input method (Japanese, Chinese, Korean, a dead key's accent) composes at the cursor, and the program gets only what you commit.

While ⌘ is held, an http or https address in the output, or a link a program gave (OSC 8), is underlined under the pointer; ⌘-click asks where to open it, as every link does ([Web pages in a work session](browser.md#where-a-link-opens)).

A program can copy to the pasteboard (OSC 52, as tmux and vim over ssh do), only from the terminal you are typing in and up to 1 MiB of text. No program can read the pasteboard.

## Keys in a terminal

| Keys | Does |
| --- | --- |
| ⌘F | Finds in the output (below). |
| ⌘K | Clears the screen at a shell. A full-screen program (an editor, tmux) keeps its own. |
| ⇧↩ | A new line in a coding agent's prompt, instead of submitting (it sends LF). At a shell, Enter. |
| ⌘← ⌘→ | The line's start and end. |
| ⌥← ⌥→ | A word back and forward. |
| ⌘⌫ ⌥⌫ | Deletes to the line's start, and a word. |
| ⌘↑ ⌘↓ | The top and the bottom. |
| ⌥ and a key, when it is Meta | Escape and the key, as shells and editors read Alt (⌥B and ⌥F move by words; ⌥↩ sends ESC CR). |

Option types your layout's characters (on many layouts @ [ ] { } | \ ~) until Settings › Terminal › Option key as Meta makes the left one, the right one or both Meta.

## In a work session

A terminal is a document of the work session it was opened in, beside the chat and its files ([Projects and work sessions](projects.md#work-sessions)). Its tab shows the title its program sets, and a ring on its icon while its program says it is at work.

## Starting one

"+" in the tab row, or New Terminal (⌥⌘T), opens a shell. ⌃`, or Terminal in the status bar at the window's foot, brings the session's terminal in front, and opens one where it has none.

## What ends a terminal

A terminal is localixd's, on the machine. It keeps running when the window closes or the device disconnects, and its session finds it again when it connects. Its shell ends when you close its tab, when the shell exits, or when localixd stops.

## Colours

Terminals support ANSI colours, 256 colours and truecolor. They use their own terminal identity and colour capabilities rather than the calling agent's captured-output settings, so an inherited `NO_COLOR` or `FORCE_COLOR=0` does not make a new terminal monochrome. You can still opt out in your shell profile or for one command: `NO_COLOR=1 command`.

## Notifications

What a program asks its terminal to tell you (a notification: OSC 9, OSC 777) waits in the Event Center until you type in that terminal.

A command you typed at a shell that ran 30 seconds or more (by default), and finished while you were not looking (its terminal out of sight, its window not the one in front, or you in another app), says so there too: one line titled by its terminal, "Finished in 4m 12s" or "Failed with 2 after 45s", with the tab's dot and, on the Mac while you are in another app, a silent notice. A newer one takes its place, and it goes when you type in that terminal. What an agent types is not told, nor a coding agent's own run: its status says it. Settings › General › Finished commands sets the time, from 10 seconds to 5 minutes, or turns it off. localixd keeps it for every client of the machine.

## tmux

A terminal says it is `xterm-256color` with true colour, and `localix-code` and its version to a program that asks (XTVERSION). tmux gives a terminal it does not know the features its `TERM` names, so tell it what this one draws, in `~/.tmux.conf`:

```sh
set -g default-terminal "tmux-256color"  # where `infocmp tmux-256color` finds it; else screen-256color
set -g mouse on
set -g focus-events on                    # programs in tmux hear the window come and go
set -g set-clipboard on                   # copy mode reaches the pasteboard (OSC 52)
set -g allow-passthrough on               # a program that wraps its sequences for tmux reaches the terminal
set -as terminal-features 'xterm-256color:RGB:usstyle:overline:strikethrough:hyperlinks:sync'
```

The last line turns on curly and coloured underlines, overline, strikethrough and links (OSC 8). It is matched by `TERM`, so it applies to every terminal that says `xterm-256color`. Inside tmux the shell's command marks stay in tmux, so no finished command is told from there.

## Finding in the output

⌘F opens a find row across the foot of the terminal's pane. What you type is searched as you type, with case ignored in every script, over the scrollback and the screen; in a full-screen program (an editor, tmux) over its screen alone, which has no scrollback. Every match is lit, the one shown brighter, and the row says which it is of how many ("3 of 12"), or "No results".

Return or ⌘G goes to the next match, ⇧Return or ⇧⌘G to the one before. Esc closes the row and gives the keys back to the terminal; nothing typed in the row reaches the program. Find, Find Next and Find Previous are in the Edit menu, and their keys can be changed in Settings like any other.
