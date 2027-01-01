<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/localixai/localix-code/HEAD/assets/logo.svg">
    <img src="assets/logo-light.svg" width="72" height="72" alt="Localix Code">
  </picture>
</p>

<h1 align="center">Localix Code</h1>

<p align="center">
  <strong>Start anywhere. Finish anywhere.</strong>
</p>

<p align="center">
  Run Claude Code, Codex, Antigravity or any ACP agent on your own computers. Start a task on your Mac,<br>
  answer the agent from your phone and review the changes in a browser or in VS Code.
</p>

<p align="center">
  <a href="https://github.com/localixai/localix-code/releases/latest"><img src="https://img.shields.io/github/v/release/localixai/localix-code?color=black&label=release" alt="Latest release"></a>
  <a href="https://localix.ai/code"><img src="https://img.shields.io/badge/platforms-Mac%20%C2%B7%20Web%20%C2%B7%20Android%20%C2%B7%20VS%20Code%20%C2%B7%20Chrome%20%C2%B7%20Obsidian%20%C2%B7%20Figma-black" alt="Platforms: Mac, Web, Android, VS Code, Chrome, Obsidian, Figma"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-black" alt="MIT License"></a>
</p>

<p align="center">
  <a href="https://localix.ai/code">Download for Mac</a> ·
  <a href="https://code.localix.ai">Open in a browser</a> ·
  <a href="https://localix.ai/code/docs/getting-started">Documentation</a> ·
  <a href="CHANGELOG.md">Changelog</a> ·
  <a href="https://localix.ai/code">localix.ai/code</a>
</p>

<p align="center">
  <img src="assets/code-dark.jpg" width="860" alt="Localix Code on the Mac: the cart's code, an iPhone with the shop's checkout and the promo code taken off, and the chat where the agent added it"><br>
  <sub>The code, the app on an iPhone and the agent, in one window</sub>
</p>

## Why Localix Code

| Why | What you get |
| --- | --- |
| **Your machines** | Agents run where your code is. Projects, terminals and sign-ins stay on that machine: Localix Code has no model of its own and keeps no copy of your code. |
| **The agents you already use** | Claude Code, Codex, Antigravity, GitHub Copilot, OpenCode or any ACP agent, on the plan you already pay for. |
| **A session per task** | Each task gets its own chat beside its terminals, files, diffs and board cards. Run several at once; pending questions and active work surface in one place. |
| **Every device** | Start on the Mac, continue from a browser or your phone. Turn on Remote Access once and your signed-in devices reach your machines over end-to-end encryption. |
| **Emulators in a tab** | An iPhone simulator, an Android emulator or a virtual machine that [twin](https://localix.ai/twin) runs on your computer opens beside the chat: its screen is live, you click and type in it, and your agent checks its work there. What a new one needs comes by itself, once you say yes. |
| **Over any app on the Mac** | The chat you have open goes on in a small window over whatever you are in: press <kbd>⌥</kbd><kbd>Space</kbd>, or hold the keys and speak. Watch a video, answer your agent, and go on. It asks macOS for no permission but the microphone. |
| **By voice** | [Speak](https://localix.ai/code/docs/voice) a message anywhere you can type one. The microphone and call button stay beside Send as you type. Your own computer turns it into text, in 78 languages. |
| **All your computers** | Add each computer that runs your agents and switch between them in one window. Each keeps its own projects, sessions and terminals. |
| **Free and open** | MIT-licensed, from a small lab without investors. |

<p align="center">
  <img src="assets/devices-dark.jpg" width="860" alt="Localix Code on the Mac: an iPhone and an Android phone side by side, both on a coffee shop's checkout with the promo code taken off, beside the chat where the agent added it"><br>
  <sub>The agent's change on an iPhone and an Android phone, <a href="https://localix.ai/code/docs/emulators">beside the chat</a></sub>
</p>

## Your chat over every app

Press <kbd>⌥</kbd><kbd>Space</kbd> in any app, and the chat you have open in Localix Code is there in the corner of the screen: the same session, model and files, with what you had half written. Press it again and it folds to a thin shelf at the edge of the screen. <kbd>⌥</kbd><kbd>⇧</kbd><kbd>Space</kbd> brings the large window with the same chat.

The shelf has a mark for each session that works, asks or has answered. Point at it to read them, and press one to open it. When an answer or a question comes, it looks out for a moment with the words, and a short question is answered right there. Drag it to whichever edge suits you.

What you are at in that app stays yours: Localix Code does not read it. An agent that is to work in your Mac's apps does it by a plugin you add to it yourself, `computer-use`.

On a call, go from the chat to the small window and back without cutting off a spoken answer. Press Stop Speaking to skip just that answer, or mute the speaker to read the rest of the conversation instead.

## Quick start

1. [Download Localix Code for Mac](https://localix.ai/code) and open it. It sets up [localixd](localixd/README.md), the daemon that runs your agents on this machine.
2. Sign in with GitHub or Google, or press Not Now to work on this Mac alone. Pick an agent in the composer's model picker (or add one in Settings › Agents).
3. Open a folder (<kbd>⌘</kbd><kbd>O</kbd>) and give the agent a task. Start parallel work sessions with <kbd>⌥</kbd><kbd>⌘</kbd><kbd>N</kbd>.

<details>
<summary><strong>On a VPS, a dedicated server or any Linux machine</strong></summary>

```sh
curl -fsSL https://dl.localix.ai/install.sh | sh -s -- --remote   # on a server, it signs in with a code
```

Then open [code.localix.ai](https://code.localix.ai) or the Android app with the same Localix Account and pick the machine. See [Getting started](https://localix.ai/code/docs/getting-started) and [Mac](https://localix.ai/code/docs/mac).

</details>

## Where you can work

| Place | What it is for | Get it |
| --- | --- | --- |
| Mac | Agents, terminals, files, diffs, Git and the project board in one window | [Download](https://localix.ai/code) |
| Web | The same window in any browser, connected to the computers on your account | [Open](https://code.localix.ai) |
| Android | A session on any of your computers, or on the phone itself, set up in one press | [Android](https://localix.ai/code/docs/phone) |
| VS Code | An agent beside your editor, active selection and failing tests | [VS Code](https://localix.ai/code/docs/vscode) |
| Obsidian | An agent beside your notes: the open note, `[[links]]`, tags | [Obsidian](https://localix.ai/code/docs/obsidian) |
| Figma | A frame turned into code, or a screen drawn as real layers | [Figma](https://localix.ai/code/docs/figma) |
| Chrome | Ask about the page in front of you, and let an agent work in it | [Chrome](https://localix.ai/code/docs/chrome) |

In every one of them you can speak a message instead of typing it, and answer your agent's questions aloud. Your computer turns the speech into text itself, in the
languages you downloaded (78 to choose from), and neither the sound nor the words go anywhere else until you press Send. In the
extensions this works on a Mac for now.

In Obsidian the plugin talks only to `localixd` on your computer, has no telemetry and installs
nothing. Your agent sends its provider what you attach and what it reads, may work outside the vault as
it does in a terminal, and usually needs an account with that provider. The
[plugin's README](apps/obsidian) says it in full. The plugin for Figma reaches `localixd` alone too, by a
code you type once ([README](apps/figma), [privacy](https://localix.ai/code/figma-privacy)).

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
