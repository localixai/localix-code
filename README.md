<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo.svg">
    <img src="assets/logo-light.svg" width="72" height="72" alt="Localix Code">
  </picture>
</p>

<h1 align="center">Localix Code</h1>

<p align="center">
  <strong>Your coding agents on your machines</strong>
</p>

<p align="center">
  Give each task a work session, with the agent's chat beside its terminals, files and changes.<br>
  On the Mac, in a browser, on Android, in VS Code and in Chrome.
</p>

<p align="center">
  <a href="https://github.com/localixai/localix-code/actions/workflows/ci.yml"><img src="https://github.com/localixai/localix-code/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status"></a>
  <a href="https://github.com/localixai/localix-code/releases/latest"><img src="https://img.shields.io/github/v/release/localixai/localix-code?color=black&label=release" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-black" alt="MIT License"></a>
  <a href="https://buymeacoffee.com/localix"><img src="https://img.shields.io/badge/Buy%20us%20a%20coffee-black?logo=buymeacoffee&logoColor=white" alt="Buy us a coffee"></a>
</p>

<p align="center">
  <a href="https://localix.ai/code">Download for Mac</a> ·
  <a href="https://code.localix.ai">Open in a browser</a> ·
  <a href="https://localix.ai/code/docs/getting-started">Documentation</a> ·
  <a href="CHANGELOG.md">Changelog</a> ·
  <a href="https://localix.ai/code">localix.ai/code</a>
</p>

<p align="center">
  <img src="assets/window-dark.png" width="860" alt="A Localix Code window on a shop's project: the project's files on the left, cart.ts open in the centre with the agent's promo code, and on the right the work session's chat, where the agent searched the code, read three files, edited two and ran the tests, with the changed files under its answer"><br>
  <sub>A work session on the Mac: the project's files, the agent's edit and its chat</sub>
</p>

## Where you can work

| Place | What it is for | |
| --- | --- | --- |
| Mac | Agents, terminals, files, Git and web pages in one window; agents work in its pages, and in your Chrome when you allow it | [Download](https://localix.ai/code) |
| Web | The same window in a browser, at code.localix.ai | [Open](https://code.localix.ai) |
| Android | Agents running on the phone itself, or a chat on another machine | [Android](https://localix.ai/code/docs/phone) |
| VS Code | An agent beside your code, your selection and a failed test | [VS Code](https://localix.ai/code/docs/vscode) |
| Chrome | Ask about the page you are on, and let an agent work in it | [Chrome](https://localix.ai/code/docs/chrome) |

Each of them talks to [localixd](localixd/README.md), a small daemon on the machine that runs
your agents. Your projects stay on that machine, and every device that opens it sees the same
sessions, terminals and board.

## Start a work session

Open a folder (⌘O) and start a chat (⇧⌘K) with an agent you already use: Claude Code, Codex or
any ACP agent. Then give it a task:

> Add a SAVE10 promo code to the cart. Show me the changes and run the tests.

While it works, give the next task its own session (⌥⌘N) and switch between them with ⌘1–9.
Questions from your agents and work waiting for review collect under the bell (⇧⌘E).
[Getting started](https://localix.ai/code/docs/getting-started) walks through it.

## Continue on another device

Sign in with your Localix Account, approve the new device on one you already trust, and choose
the machine. The agent keeps working where it runs, and the device you open catches up with what
it missed. The hosted relay that joins devices on different networks is not running yet;
[How devices sync](https://localix.ai/code/docs/sync) says what works today.

## Run agents on your phone

Localix Code for Android sets up Ubuntu inside the app, with localixd, the agents you pick and a
terminal, without root. Your agents then run on the phone itself. Web pages open inside the app as
they do on the Mac, with Find, Comment on an Element and a page size of their own; the agent's
hands in those pages are on the Mac only for now.
[Your Android as a server](https://localix.ai/code/docs/android-server) covers setup, storage and
repair.

## Documentation

[Getting started](https://localix.ai/code/docs/getting-started) ·
[How devices sync](https://localix.ai/code/docs/sync) ·
[Connecting agents](https://localix.ai/code/docs/agents) ·
[Your Android as a server](https://localix.ai/code/docs/android-server)<br>
[Security](https://localix.ai/code/docs/security) ·
[Configuration](https://localix.ai/code/docs/configuration) ·
[All documentation](https://localix.ai/code/docs/getting-started)

## Support

Localix Code is free and made by a small lab without investors. If it saves you time, you can
[buy us a coffee](https://buymeacoffee.com/localix).

## Contributing

Start with [AGENTS.md](AGENTS.md) and [CONTRIBUTING.md](CONTRIBUTING.md); how the clients are
built is in [docs/client-architecture.md](docs/client-architecture.md). The daemon,
[localixd](localixd/README.md), lives in `localixd/` and the relay and the session service in
`server/`, each with its own guide and checks.

## License

MIT, see [LICENSE](LICENSE).
