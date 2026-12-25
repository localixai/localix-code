<!-- Made from site/content/docs/obsidian.md: change that file, then run `bun run readmes`. -->

# Localix Code for Obsidian

Your coding agents beside your notes. Ask about the note you have open, let an agent work across the vault, and open every note it names with a press. The agents are the ones you added to localixd (Claude Code, Codex, any ACP agent), and the chats are the ones the Mac app, the browser and VS Code show.

![Obsidian with a spring menu note open and the Localix Code chat on the right, its answer linking to the notes](../../site/public/shots/obsidian.webp)

The agent read three tastings, filled the note's table and answered with links to the notes.

![Three moments of the chat in Obsidian: a new session; the @ list with a note found by its alias, notes and a folder; and the agent asking before it renames a note](../../site/public/shots/obsidian-chat.webp)

A new session offers to ask about the open note, `@` finds a note by its alias, and the agent asks before it renames one.

## Install

1. Install localixd, unless the Mac app or VS Code already did:

   ```sh
   curl -fsSL https://dl.localix.ai/install.sh | sh
   ```

2. Put the plugin's three files into your vault. It is not in Obsidian's community catalogue yet, so they come from [its release](https://github.com/localixai/localix-code/releases/tag/0.1.1). In a terminal, from the vault's folder:

   ```sh
   mkdir -p .obsidian/plugins/localix-code
   cd .obsidian/plugins/localix-code
   curl -fsSLO "https://github.com/localixai/localix-code/releases/download/0.1.1/{main.js,manifest.json,styles.css}"
   ```

3. Turn on Localix Code in Settings › Community plugins.
4. Open the chat from the ribbon and add an agent in its Settings.

You need Obsidian 1.13 or later on a Mac with Apple silicon or on Linux. Phones and tablets are not supported, because the agents run on your computer. The plugin never installs or updates localixd or an agent by itself: when localixd is missing, the chat shows the command above and looks again when you come back.

## What it does

- The note you are in is the context. The open file, or the lines you selected, goes with your message as a chip. Press the chip to leave it out.
- `@` finds your notes by name, folder or alias, the last open first.
- Answers link to your notes. A `[[link]]` in an answer opens the note, at its heading or block. Formulas, tables and diagrams are drawn.
- Add from anywhere. Drag a note or a folder from the file list onto the chat, or choose Add to chat in the menu of a file or of the editor.
- The agent knows Obsidian. It sees which notes are open and shows you one at a line. It reads a note's links both ways, finds notes by tag and property, and renames a note through Obsidian, so the links to it follow.
- You see each change, with its lines and an Undo, and you answer before the agent acts when its mode is to ask.
- It wears your theme. Colours and faces come from the vault's theme, light or dark.

The chat opens in the right dock from the ribbon. You can also open it in a tab or move it to a window of its own, and have several at once. Closing a chat does not stop its agent: the turn goes on in localixd.

## Commands

No command takes a key: set your own in Settings › Hotkeys. Obsidian's keys also work while you type in the chat.

| Command | What it does |
| --- | --- |
| Open chat | Shows the chat, or opens one in the right dock |
| New session | Starts a new chat |
| Open chat in a new tab | A chat among your notes |
| Session history | Your earlier chats |
| Add note or selection to chat | Puts the note, or the lines you selected, into the message |
| Chat settings | Agents, models and the chat |

## Network, files and accounts

- The plugin makes no network request of its own and has no telemetry. It starts localixd on your computer and talks to it directly.
- localixd starts your agent, and the agent sends its provider (Anthropic, OpenAI or whichever you chose) your messages, what you attach and what it reads. Most agents need an account or a key with their provider, some of them paid. Localix Code needs no account.
- localixd fetches the public list of agents and, for an agent you add, its adapter from npm. It reaches Localix's servers only when you sign in to use your computer from another device. See [its documentation](https://localixd.localix.ai/).
- An agent works in the vault's folder and may read, change or run things outside it, as it does in a terminal. In a mode that asks, you see each step before it is taken. The plugin itself looks outside the vault only for the localixd program.

A link to a file outside the vault, or of a kind Obsidian cannot show, is shown in the system's file manager and never opened, so an agent's words cannot start a program.

---

[This page in the docs](https://localix.ai/code/docs/obsidian) · [How it is built](DEVELOPMENT.md) · [Changelog](https://github.com/localixai/localix-code/blob/main/CHANGELOG.md) · [MIT License](https://github.com/localixai/localix-code/blob/main/LICENSE)
