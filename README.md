<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/localixai/localix-code/HEAD/assets/logo.svg">
    <img src="assets/logo-light.svg" width="72" height="72" alt="Localix Code">
  </picture>
</p>

<h1 align="center">Localix Code</h1>

<p align="center">
  <strong>Your agent comes to you.</strong>
</p>

<p align="center">
  Claude Code, Codex or any other coding agent works on your computer.<br>
  When it needs you, it asks in the app you are in, or on your phone.
</p>

<p align="center">
  <a href="https://localix.ai/code"><strong>Download for Mac</strong></a> ·
  <a href="https://code.localix.ai">Web</a> ·
  <a href="https://localix.ai/code/docs/phone">Android</a> ·
  <a href="https://localix.ai/code/docs/getting-started">Docs</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

<p align="center">
  <img src="assets/edge.jpg" width="100%" alt="The corner of a Mac's screen: a black shelf at its right edge with the marks of Claude Code, Codex and OpenCode, and beside it a card in which Claude Code asks to run the tests, with the pointer on Allow">
</p>

A thin shelf stays at the edge of your screen, over every app. It says how long an agent has been at work and how many wait for you. Point at it and the chat comes out: read, answer, drop a file, and go on with what you were doing.

It runs the agents you already use, on the plan you already pay for. Free and open source.

## The whole of it, on your Mac and your phone

<p align="center">
  <img src="assets/window.jpg" width="100%" alt="Localix Code on a Mac, its window of glass: the shop's files, the change Claude Code made to the cart and the chat about it, and the same chat on a phone">
</p>

## What you get

<table>
  <tr>
    <td width="42%">
      <h3>In the notch, or at any side</h3>
      Put the shelf on the right, the left, the top or the bottom, or in your Mac's notch. A short question is answered right there.
      <br><br><a href="https://localix.ai/code/docs/wing">The small window</a>
    </td>
    <td><img src="assets/notch.jpg" alt="The shelf in a Mac's notch with the agents' marks, and a question under it with Don't and Allow"></td>
  </tr>
  <tr>
    <td>
      <h3>Talk to it</h3>
      Call your agent and go on with your hands free. Your own computer turns speech into text, in 78 languages.
      <br><br><a href="https://localix.ai/code/docs/voice">Voice</a>
    </td>
    <td><img src="assets/call.jpg" alt="A call at the edge of the screen: the voice, the clock, and the agent's words, Done. The totals agree now"></td>
  </tr>
  <tr>
    <td>
      <h3>See the app it changed</h3>
      An iPhone simulator, an Android emulator or a virtual machine opens beside the chat. You press in it, and the agent checks its work there.
      <br><br><a href="https://localix.ai/code/docs/emulators">Emulators</a>
    </td>
    <td><img src="assets/phones.jpg" alt="An iPhone and an Android phone side by side in Localix Code, both on a shop's checkout with the promo code taken off"></td>
  </tr>
  <tr>
    <td>
      <h3>Inside your tools</h3>
      In VS Code, Chrome, Obsidian and Figma the agent also sees what you have open, and can work on it.
      <br><br><a href="https://localix.ai/code/docs/vscode">VS Code</a> · <a href="https://localix.ai/code/docs/chrome">Chrome</a> · <a href="https://localix.ai/code/docs/obsidian">Obsidian</a> · <a href="https://localix.ai/code/docs/figma">Figma</a>
    </td>
    <td><img src="assets/tools.jpg" alt="Localix Code beside a shop's cart in VS Code"></td>
  </tr>
</table>

- **Your agents.** Claude Code, Codex, Antigravity, GitHub Copilot, OpenCode or any [ACP](https://agentclientprotocol.com) agent.
- **Your computer.** Code, terminals and sign-ins stay on it. Localix Code has no model of its own and keeps no copy of your code.
- **Every device.** The same chats on your phone and in a browser, over end-to-end encryption.
- **Many at once.** A session per task, each with its files, diffs, terminals and Git.

## Quick start

1. [Download Localix Code for Mac](https://localix.ai/code) and open it. It sets up [localixd](localixd/README.md), the daemon that runs your agents on this machine.
2. Sign in with GitHub or Google, or press Continue Without an Account to work on this Mac alone. Then choose your agent; you can add others in Settings › Agents.
3. Open a folder (<kbd>⌘</kbd><kbd>O</kbd>) and give the agent a task. Start parallel work sessions with <kbd>⌥</kbd><kbd>⌘</kbd><kbd>N</kbd>.

<details>
<summary><strong>On a VPS, a dedicated server or any Linux machine</strong></summary>

```sh
curl -fsSL https://dl.localix.ai/install.sh | sh -s -- --remote   # on a server, it signs in with a code
```

Then open [code.localix.ai](https://code.localix.ai) or the Android app with the same Localix Account and pick the machine. See [Getting started](https://localix.ai/code/docs/getting-started) and [Mac](https://localix.ai/code/docs/mac).

</details>

## Get it

| | |
| --- | --- |
| Mac | [Download](https://localix.ai/code) (Apple silicon, macOS 13 or later) |
| Web | [code.localix.ai](https://code.localix.ai), nothing to install |
| Android | [The app](https://localix.ai/code/docs/phone), where agents can run on the phone itself too |
| Linux | `curl -fsSL https://dl.localix.ai/install.sh \| sh -s -- --remote`, then work there from a browser |
| VS Code, Chrome, Obsidian, Figma | [VS Code](https://localix.ai/code/docs/vscode) · [Chrome](https://localix.ai/code/docs/chrome) · [Obsidian](https://localix.ai/code/docs/obsidian) · [Figma](https://localix.ai/code/docs/figma) |

## How it works

```mermaid
flowchart LR
  devices["Mac, browser, Android,<br>VS Code, Chrome,<br>Obsidian, Figma"]
  daemon["localixd<br>on your machine"]
  agents["Claude Code, Codex,<br>Antigravity, any ACP agent"]
  work["Your projects,<br>terminals and Git"]
  devices <-- "end-to-end encrypted" --> daemon
  daemon --> agents
  daemon --> work
```

Every surface speaks to `localixd` on the machine that runs your agents. Devices on other networks reach it through a zero-knowledge relay that forwards sealed Noise frames it cannot decrypt ([Security](https://localix.ai/code/docs/security)).

## Documentation

| Page | What it covers |
| --- | --- |
| [Getting started](https://localix.ai/code/docs/getting-started) | First session, Remote Access and headless setup |
| [Connecting agents](https://localix.ai/code/docs/agents) | Registry agents, sign-in flows and custom ACP commands |
| [Connect another device](https://localix.ai/code/docs/devices) | Switching machines from Web and Android without pairing codes |
| [Agents on the phone](https://localix.ai/code/docs/phone#agents-on-the-phone) | Running agents on the phone itself, with no computer |
| [Security](https://localix.ai/code/docs/security) | What the app, localixd and the relay can reach |

## Support

Localix Code is free and made by a small lab without investors.

Questions, ideas and what you built are welcome on Reddit, in [r/LocalixLab](https://www.reddit.com/r/LocalixLab/).

## Contributing

Start with [AGENTS.md](AGENTS.md) and [CONTRIBUTING.md](CONTRIBUTING.md); client architecture is in [docs/client-architecture.md](docs/client-architecture.md). The daemon lives in [`localixd/`](localixd/README.md) and the relay and session service in `server/`.

## License

MIT, see [LICENSE](LICENSE), and so is `localixd`, the program the apps talk to ([its own word on it](localixd/README.md#license)).

<sub>Made by [Localix Lab](https://localix.ai)</sub>
