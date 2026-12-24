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

1. Install `localixd`, unless the Mac app or VS Code already did:

   ```sh
   curl -fsSL https://dl.localix.ai/install.sh | sh
   ```

2. Build the plugin with [Bun](https://bun.sh). It is not in Obsidian's community catalogue yet.

   ```sh
   git clone https://github.com/localixai/localix-code
   cd localix-code
   bun install
   bun run --cwd apps/obsidian build
   ```

3. Copy the folder `apps/obsidian/dist` into your vault as `.obsidian/plugins/localix-code`, then
   turn on **Localix Code** in Settings › Community plugins.
4. Open the chat from the ribbon and add an agent in its Settings.

You need Obsidian 1.13 or later on macOS or Linux. Phones and tablets are not supported, because the
agents run on your computer. The plugin never installs or updates `localixd` or an agent by itself:
when `localixd` is missing, the chat shows the command above and looks again when you come back.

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

## Network, files and accounts

- The plugin makes no network request of its own and has no telemetry. It starts `localixd` on your
  computer and talks to it directly.
- `localixd` starts your agent, and the agent sends its provider (Anthropic, OpenAI or whichever you
  chose) your messages, what you attach and what it reads. Most agents need an account or a key with
  their provider, some of them paid. Localix Code needs no account.
- `localixd` fetches the public list of agents and, for an agent you add, its adapter from npm. It
  reaches Localix's servers only when you sign in to use your computer from another device. See
  [its documentation](https://localixd.localix.ai/).
- An agent works in the vault's folder and may read, change or run things outside it, as it does in
  a terminal. In a mode that asks, you see each step before it is taken. The plugin itself looks
  outside the vault only for the `localixd` program.

A link to a file outside the vault is shown in the system's file manager and never opened, so an
agent's words cannot start a program.

## How it is built

`src/page` is the chat, the shared page of `packages/ui` in a frame of its own, so Obsidian's styles
and the chat's do not touch. `src/plugin` runs the shared client (`packages/runtime`) and answers it
with Obsidian; `packages/local-daemon` finds, installs and starts `localixd`, as it does for VS Code.
The build puts the page into `main.js`, since a plugin is three files.

## License

MIT, as the rest of [Localix Code](../../LICENSE).
