<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo.svg">
    <img src="assets/logo-light.svg" width="72" height="72" alt="Localix Code">
  </picture>
</p>

<h1 align="center">Localix Code</h1>

<p align="center">
  <strong>The native workspace for many coding agents at once</strong>
</p>

<p align="center">
  A work session per task for Claude Code, Codex or any ACP agent.<br>
  In the app for macOS, in VS Code, in Chrome and on Android.
</p>

<p align="center">
  <a href="https://github.com/localixai/localix-code/actions/workflows/ci.yml"><img src="https://github.com/localixai/localix-code/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status"></a>
  <a href="https://github.com/localixai/localix-code/releases/latest"><img src="https://img.shields.io/github/v/release/localixai/localix-code?color=black&label=release" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-black" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/macOS-black" alt="macOS">
  <a href="https://buymeacoffee.com/localix"><img src="https://img.shields.io/badge/Buy%20us%20a%20coffee-black?logo=buymeacoffee&logoColor=white" alt="Buy us a coffee"></a>
</p>

<p align="center">
  <a href="https://code.localix.ai">Download for macOS</a> ·
  <a href="#install">Install</a> ·
  <a href="#localix-code-for-vs-code">VS Code</a> ·
  <a href="#localix-code-for-chrome">Chrome</a> ·
  <a href="#localix-code-for-phones">Android</a> ·
  <a href="https://code.localix.ai/docs/getting-started">Docs</a> ·
  <a href="CHANGELOG.md">Changelog</a> ·
  <a href="https://code.localix.ai">code.localix.ai</a>
</p>

<p align="center">
  <img src="assets/places-dark.jpg" width="860" alt="Localix Code in four places: the app's window, VS Code and an Android phone on the same shop's project, where the agent added a promo code, edited two files and ran the tests, and Chrome beside a booking form the agent filled in"><br>
  <sub>One chat in four places: the app, VS Code, Chrome and Android</sub>
</p>

## What it is

You hand several tasks to coding agents at once. Localix Code gives each task a work session:
the agent's chat on the right, and around it the terminals and files it opens and its cards on
the board; the web pages it opens are in your Chrome. What one session opens stays in it, so agents work side by side, in one
project or across many, and you move between them with ⌘1–9. Every session comes back as you
left it, even after a restart.

<p align="center">
  <img src="assets/window-dark.png" width="860" alt="A Localix Code window on a shop's project: the project's files on the left, cart.ts open in the centre with the agent's promo code, and on the right the work session's chat, where Claude Code searched the code, read three files, edited two and ran the tests, with the changed files under its answer"><br>
  <sub>The app on macOS: a project's files, the editor and the session's chat</sub>
</p>

- Any agent. Claude Code, Codex, OpenCode or any ACP agent talks in the chat, through
  [localixd](localixd/README.md) on your machine; any command-line agent runs in a
  terminal as its maker ships it. Agents of the ACP registry are added, and signed in, from the
  chat's Manage Agents, without a terminal, and so is any other ACP agent, by its command.
- One window for the task. Terminals, the editor, Git and the project's board. On the Mac, web
  pages open inside the window as tabs, with their address, Page Size, Find and Comment on an
  Element: the comment goes to the chat as a chip, the way a file does, a page in front is
  offered as the message's context, and any open page is attached from `@` › Pages. Elsewhere they open in your Chrome, through Localix Code for
  Chrome (below).
- The agent works the window. The agent in the chat reads the window as it stands (the project,
  the work session, its branch and uncommitted files, what waits for you), opens terminals and
  files beside it and pages (on the Mac in the window's own page tabs, elsewhere in your Chrome),
  acts in them and works the board, through the window's own MCP tools,
  granted to that chat alone; Agent access in Settings turns them off for every chat. A card of
  the board runs in a chat, and is context for any chat of the project: `@` › Board, or the
  card open on the board, offered as the open file is.
- A terminal is a plain terminal. An agent you type into one is a program like any other: the
  app starts, names and resumes none, and shows what the program says of itself (at work,
  waiting, asking leave) on its tab and in the Event Center. When a command that finished out of
  sight is told is kept by localixd, so every client of the machine shares it.
- Files and Git through the daemon. The tree, the editor and the Git view read and change the
  disk through localixd, by the rules it keeps for every client: nothing outside the project,
  nothing written over a change another hand made, a discarded file to the system's trash.
  In the Web, things are dragged where they go, one or several chosen together: a file or
  folder into the chat as context, onto a folder to move it (⌥ copies; Undo moves it back),
  onto a terminal to type its path, a tab along the row, and files from your computer onto a
  folder of the project.
- The same window on the Web: the desktop window's light and dark themes and frame, and where
  its shell has glass, the desktop through it at the Transparency you set.
- Native and local. One small Rust program on the system's WebView, no Electron. No account and
  no model inside: the agents are the ones you already run.
- In your editor too. The same chat and agents in VS Code, Cursor and Windsurf, and the same
  window tool there: its agent lists, opens and types into the editor's files and terminals.

## Install

macOS 13 or later on Apple Silicon: download the app from
[code.localix.ai](https://code.localix.ai) and drag it to Applications. It is signed and notarized,
and from 0.10.0 it updates itself.

Or one line in a terminal:

```sh
curl -fsSL https://raw.githubusercontent.com/localixai/localix-code/main/install.sh | sh
```

Builds for Linux and Windows are to come. Building from source and the other options are in
[Getting started](https://code.localix.ai/docs/getting-started).

## Quick start

1. Open a project: Open Folder… (⌘O), or Open as Project on a folder in the tree of files. It
   opens as you left it.
2. Start a chat with an agent you have installed (⇧⌘K), or run one in a terminal (⌥⌘T). ⌃`, or
   Terminal in the status bar, brings the session's terminal in front.
3. Give the next task its own work session (⌥⌘N), and switch between them with ⌘1–9.

Questions from your agents, cards waiting for review, programs that ended, and the app's own
updates while they download collect under the bell in the title bar (⇧⌘E).

The first time each place (the app, VS Code, Chrome, the phone) reaches localixd, it welcomes you
in two steps: what it does, then the other places Localix Code is in. Skip or Escape closes it,
and it does not come back.

## Your Localix Account

Sign in once on a computer and every place on it knows who you are. localixd signs in to your
Localix ID at [id.localix.ai](https://id.localix.ai) and keeps the tokens on
that computer: the app, VS Code and Chrome never hold them. They show who is signed in and ask
localixd to sign in or out. Without an account everything on the computer works as before.

<p align="center">
  <img src="assets/account-dark.png" width="860" alt="How the account fits together: on this computer the Localix Code app, VS Code and Chrome speak to localixd over ACP; localixd alone signs in to id.localix.ai with OpenID Connect and keeps the tokens, and with its token reaches the relay at code.localix.ai/relay, which joins it to your other machines (a phone, a server), each with its own localixd signed in to the same account"><br>
  <sub>One sign-in per computer, held by localixd; the places on it only show it</sub>
</p>

Signed in, localixd reaches your other machines through the relay. A new device joins only when
you allow it on one you already trust: a window over whatever is on the screen asks for the six
digits the new device shows. The account's page in localixd's panel lists your devices, and one
removed loses its access at once.

## Documentation

On [code.localix.ai/docs](https://code.localix.ai/docs/getting-started):

- [Getting started](https://code.localix.ai/docs/getting-started): install, update, build from source
- [Connecting agents](https://code.localix.ai/docs/agents): which agents, and what they tell you
- [Terminals and sessions](https://code.localix.ai/docs/terminals)
- [The board](https://code.localix.ai/docs/board)
- [Files and the editor](https://code.localix.ai/docs/files), [projects and windows](https://code.localix.ai/docs/projects)
- [Shortcuts and settings](https://code.localix.ai/docs/shortcuts), [configuration](https://code.localix.ai/docs/configuration)
- [Security](https://code.localix.ai/docs/security): what the app can reach, and what it never does

How it is built: [docs/client-architecture.md](docs/client-architecture.md). What changed: [CHANGELOG.md](CHANGELOG.md).

## Localix Code for VS Code

The app's chat as an extension for VS Code, Cursor, Windsurf and the other editors built on VS
Code. It works without the app: on its first run it installs localixd and keeps it updated.
Beside the chat, it gives the agent what your editor knows of the code (problems, definitions,
references), sends a selection or a failed test to the chat in one click, and writes commit
messages from the staged changes. Like the app, it reads your project's files and Git only
through localixd, and nothing outside the project's folders.

<p align="center">
  <img src="assets/vscode-dark.png" width="860" alt="VS Code on the same shop's project: the explorer on the left, cart.ts open in the centre with the agent's edit, and the Localix Code chat in the Secondary Side Bar after the agent edited two files and ran the tests"><br>
  <sub>VS Code with the chat in the Secondary Side Bar</sub>
</p>

Install it from the [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=localix.code)
or [Open VSX](https://open-vsx.org/extension/localix/code) (Cursor, Windsurf), or with
`ext install localix.code` in Quick Open.
Its features, commands, settings and privacy are in
[its README](apps/vscode/extension/README.md).

<p align="center">
  <img src="assets/vscode-chat-dark.png" width="860" alt="The same chat in a VS Code side bar, four moments: a new chat with what to start with and its keys; a message with three attachments over the field; an answer with its code, the two files it changed and the replies it suggests; and the agent asking a question with numbered choices"><br>
  <sub>The extension in VS Code: a new chat, attachments, an answer with its changes, a question</sub>
</p>

## Localix Code for Chrome

The same chat beside the page you are on, in Chrome's side panel: the page (its title, address
and what you selected) goes to the agent as context, and the agent reads the page, fills in
forms, clicks, opens a second page beside yours and sorts your tabs into groups when you ask.
Alt+L opens it, and the page's right-click menu asks it about the page or a selection.

![Localix Code for Chrome beside a booking form the agent filled in and submitted](apps/chrome/docs/shots/form.jpg)

Chrome starts localixd for it, so there is
nothing to set up beyond installing localixd (by its installer, the app or VS Code: each lets
Chrome start the copy it puts in place), and it works only on this computer. It is also
where the app's agents open and work web pages: without it, an agent asked for a page says to
install it, and the window offers it once a run. Add it from the
[Chrome Web Store](https://chromewebstore.google.com/detail/nnpccconldndckkkfgjhnininfjmapfp); [its README](apps/chrome/README.md) says how it is built.

## Localix Code for phones

The same chats on an Android phone. One tap sets up a server on the phone itself, localixd with
the agents you pick and nothing else to install. Start a chat, answer an agent's question and
follow its work from wherever you are.

![Localix Code on an Android phone: the same chat on the shop's project, with the agent's edits, the test run and the two changed files](assets/phone-dark.png)

Install it from [Google Play](https://play.google.com/store/apps/details?id=ai.localix.code);
[its README](apps/web/README.md) says how it is built.

## Support

Localix Code is free and made by a small lab without investors. If it saves you time, you can
[buy us a coffee](https://buymeacoffee.com/localix).

## Contributing

Start with [AGENTS.md](AGENTS.md) and [CONTRIBUTING.md](CONTRIBUTING.md). More:
[docs/client-architecture.md](docs/client-architecture.md) · the landing page and
docs site in `site/` · the daemon every client speaks to, [localixd](localixd/README.md), in
`localixd/` with its own guide, checks and licence · the relay that joins your machines, in
`server/` ([its wire](server/docs/RELAY.md), [its guide](server/AGENTS.md)).

## License

MIT, see [LICENSE](LICENSE).
