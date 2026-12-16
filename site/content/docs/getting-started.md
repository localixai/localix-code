# Getting started

Choose where your agents run, open a folder as a project and give an agent its first task. Your coding agents run on your own machines, and Localix Code is where you work with them.

## Two words

A machine is a computer or a phone where localixd runs, your projects live and agents do their work. A device is where you open Localix Code. Your Mac is often both.

## Choose where to work

| Place | What it needs today |
| --- | --- |
| [Mac](mac.md) | An Apple silicon Mac and a Localix Account. The app finds or installs localixd itself. |
| [VS Code](vscode.md) | localixd on the same machine, which the extension installs. |
| [Chrome](chrome.md) | localixd on the same computer. |
| [Android](phone.md) | A 64-bit ARM phone and a Localix Account. Agents run in a Linux system on the phone itself, or on a machine of the account. |
| [Web](web.md) | A browser and a Localix Account, with a machine of the account that runs localixd. |

The Mac app, the Android app and the Web sign in to your Localix Account first, with GitHub or Google. Each place but the Web then starts on the machine it sits on. Reaching another machine goes through the account and the relay, which [Connect another device](devices.md) describes.

## Install on a Mac

Download [`Localix-Code-macos.dmg`](https://github.com/localixai/localix-code/releases/latest/download/Localix-Code-macos.dmg), open it and drag the app to Applications. Or run one line in a terminal:

```sh
curl -fsSL https://raw.githubusercontent.com/localixai/localix-code/main/install.sh | sh
```

[Mac](mac.md) has the details: what the script checks, updates and building from source.

## Open a project

Open Folder… (⌘O) opens a folder as a project. A project you come back to opens as you left it. [Projects and work sessions](projects.md) says what a project holds.

## Connect an agent

Start a work session with New Work Session (⌥⌘N). Its agent is one that localixd runs on the machine, and you pick it and its model in the composer. An agent that is not installed yet is added from Settings › Agents, without a terminal. [Connecting agents](agents.md) has the rest.

## Finish one task

Ask for something small, such as "add a SAVE10 promo code to the cart and run the tests". The agent's chat sits beside the terminals and files it opens, and the files it changed show under its answer. Review them in Git in the side, or in [the editor](files.md).

Give the next task its own work session. Each one keeps its documents, and agents in different sessions work side by side.
