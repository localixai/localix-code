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
  Run Claude Code, Codex or any ACP agent on your own computer, and work with them from the Mac,<br>
  a browser, Android, VS Code or Chrome. Your code stays on your machine.
</p>

<p align="center">
  <a href="https://github.com/localixai/localix-code/releases/latest"><img src="https://img.shields.io/github/v/release/localixai/localix-code?color=black&label=release" alt="Latest release"></a>
  <a href="https://localix.ai/code"><img src="https://img.shields.io/badge/platforms-Mac%20%C2%B7%20Web%20%C2%B7%20Android%20%C2%B7%20VS%20Code%20%C2%B7%20Chrome-black" alt="Platforms: Mac, Web, Android, VS Code, Chrome"></a>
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

## Why Localix Code

| Why | What you get |
| --- | --- |
| **Your machines** | Agents run where your code is. Your projects, terminals and the agents' sign-ins stay on that machine: Localix Code has no model of its own and keeps no copy of your code. |
| **The agents you already use** | Claude Code, Codex or any ACP agent, on the plan you already pay for. |
| **A session per task** | Each task gets its own chat beside its terminals, files and changes. Run several at once; their questions and finished work collect under one bell. |
| **Every device** | Start on the Mac, look in from a browser or your phone. Sign in with the same account and your computers are there, and what passes between your devices is end-to-end encrypted. |
| **Free and open** | MIT-licensed, from a small lab without investors. |

## Start

1. [Download Localix Code for Mac](https://localix.ai/code) and open it. It sets up
   [localixd](localixd/README.md), the small program that runs your agents on this machine.
2. Sign in with GitHub or Google, and pick an agent you already use in the chat's model picker.
3. Open a folder (⌘O) and give the agent a task:

   > Add a SAVE10 promo code to the cart. Show me the changes and run the tests.

While it works, give the next task its own session (⌥⌘N) and switch between them with ⌘1 to ⌘9.
[Getting started](https://localix.ai/code/docs/getting-started) walks through it, and
[Mac](https://localix.ai/code/docs/mac) has the install from a terminal and from source.

## Where you can work

| Place | What it is for | Get it |
| --- | --- | --- |
| Mac | Agents, terminals, files, Git and web pages in one window | [Download](https://localix.ai/code) |
| Web | The same window in a browser, on a machine of your account | [Open](https://code.localix.ai) |
| Android | Agents running on the phone itself, or a chat on another machine | [Android](https://localix.ai/code/docs/phone) |
| VS Code | An agent beside your code, your selection and a failed test | [VS Code](https://localix.ai/code/docs/vscode) |
| Chrome | Ask about the page you are on, and let an agent work in it | [Chrome](https://localix.ai/code/docs/chrome) |

To continue on another device, sign in with the same Localix Account and choose the computer ([Connect another device](https://localix.ai/code/docs/devices)):

- **No pairing code:** turn on Remote Access on the computer itself (Settings › Computers or the composer's globe); every device signed in to your account reaches it, and off/asleep/out-of-date machines say where to fix them.
- **Keep working where it runs:** the agent keeps going on the machine while you switch devices, and the device you open catches up with what it missed.
- **Approval mode:** computers set to approve each device still ask for a six-digit code once.

## How it works

```mermaid
flowchart LR
  devices["Mac, browser, Android,<br>VS Code, Chrome"]
  daemon["localixd<br>on your machine"]
  agents["Claude Code, Codex,<br>any ACP agent"]
  work["Your projects,<br>terminals and Git"]
  devices <-- "end-to-end encrypted" --> daemon
  daemon --> agents
  daemon --> work
```

Every place talks to localixd on the machine that runs your agents. Devices on other networks
reach it through a relay that passes only encrypted frames it cannot read.
[Security](https://localix.ai/code/docs/security) says what each part can see.

## Documentation

| Page | What it covers |
| --- | --- |
| [Getting started](https://localix.ai/code/docs/getting-started) | The first session, from install to a finished task |
| [Connecting agents](https://localix.ai/code/docs/agents) | The agents you can pick, and adding one by its command |
| [How devices sync](https://localix.ai/code/docs/sync) | What stays on the machine and what a device sees |
| [Your Android as a server](https://localix.ai/code/docs/android-server) | Agents on the phone itself: setup, storage and repair |
| [Security](https://localix.ai/code/docs/security) | What the app, localixd and the relay can reach |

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

<sub>Made by [Localix Lab](https://localix.ai)</sub>
