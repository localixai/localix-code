# Localix Code for Obsidian

Your coding agents beside your notes. Ask about the note you have open, let an agent work across the
vault, and open every note it names with a press. The agents are the ones you added to `localixd`,
the Localix daemon on your computer (Claude Code, Codex, any ACP agent), and the chats are the ones
the Mac app, the browser and VS Code show.

![Obsidian with a spring menu note open: the agent read three tastings, filled the note's table and answered in the chat on the right with links to the notes](../../assets/obsidian-dark.png)

## What it does

![Three moments of the chat in Obsidian's side dock: a new session that offers to ask about the open note; the @ list with a note found by its alias, notes and a folder; and the agent asking before it renames a note](../../assets/obsidian-chat-dark.png)

- The note you are in is the context. The open file, or the lines you selected, goes with your
  message as a chip. Press the chip to leave it out.
- `@` finds your notes by name, folder or alias, the last open first.
- Answers link to your notes. A `[[link]]` in an answer opens the note, at its heading or block.
  Formulas, tables and diagrams are drawn.
- Add from anywhere. Drag a note or a folder from the file list onto the chat, or choose
  **Add to chat** in the menu of a file or of the editor.
- The agent knows Obsidian. It sees which notes are open and shows you one at a line. It reads a
  note's links both ways, finds notes by tag and property, and renames a note through Obsidian, so
  the links to it follow.
- You see each change, with its lines and an Undo, and you answer before the agent acts when its
  mode is to ask.
- It wears your theme. Colours and faces come from the vault's theme, light or dark.

The chat opens in the right dock from the ribbon. You can also open it in a tab or move it to a
window of its own, and have several at once. Closing a chat does not stop its agent: the turn goes
on in `localixd`.

## Install

The plugin is not in Obsidian's community catalogue yet. Build it with [Bun](https://bun.sh):

```sh
git clone https://github.com/localixai/localix-code
cd localix-code
bun install
bun run --cwd apps/obsidian build
```

Copy the folder `apps/obsidian/dist` into your vault as `.obsidian/plugins/localix-code`, then turn
on **Localix Code** in Settings › Community plugins.

You need Obsidian 1.13 or later on macOS or Linux. Phones and tablets are not supported, because the
agents run on your computer.

**It downloads and runs a program.** When no `localixd` is found, the plugin downloads it from
`dl.localix.ai` as you open the chat. It checks the release's signature and hash before anything is
placed in `~/.localixd/bin`. Turn off **Install localixd automatically** to be asked first. Then add
an agent in the chat's Settings.

## Commands

No command takes a key: set your own in Settings › Hotkeys. Obsidian's keys also work while you type
in the chat.

| Command | What it does |
| --- | --- |
| Open chat | Shows the chat, or opens one in the right dock |
| New session | Starts a new chat |
| Open chat in a new tab | A chat among your notes |
| Session history | Your earlier chats |
| Add note or selection to chat | Puts the note, or the lines you selected, into the message |
| Chat settings | Agents, models and the chat |

## What leaves your computer

The plugin has no server and sends no statistics. Your agent sends its provider what you attach and
what it reads in the vault, as it does in a terminal. The agent has the access you give it: a mode
that asks shows each step before it is taken.

A link to a file outside the vault is shown in the system's file manager and never opened, so an
agent's words cannot start a program.

## How it is built

`src/page` is the chat, the shared page of `packages/ui` in a frame of its own, so Obsidian's styles
and the chat's do not touch. `src/plugin` runs the shared client (`packages/runtime`) and answers it
with Obsidian; `packages/local-daemon` finds, installs and starts `localixd`, as it does for VS Code.
The build puts the page into `main.js`, since a plugin is three files.
