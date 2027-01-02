# Getting started

Get the app, sign in, turn on Remote Access, and give an agent its first task. Your coding agents run on your own computers, and Localix Code is where you work with them.

> [!TABS] Walkthrough
> #### Mac
> Open a folder and ask an agent to make a change.
>
> [![The cart file and the agent’s test results in the Mac app](../../public/shots/window.webp)](../../public/shots/window.webp)
> #### Chrome
> Ask about the page you are on: here, its coffee recipe worked out for 20 grams.
>
> [![A coffee's page beside the chat, where the agent answers with the page's recipe worked out for 20 grams](../../public/shots/chrome.webp)](../../public/shots/chrome.webp)
> #### Android
> Review a project session from your phone.
>
> [![An agent’s test results and changed files on Android](../../public/shots/phone.webp)](../../public/shots/phone.webp)

## Three words

A computer is where your projects live and agents do their work. It shows up in your account as soon as you sign in to Localix Code on it. A device is where you open Localix Code: a phone, a browser, an editor. Your Mac is often both. Remote Access is a switch on the computer: while it is on, your other devices signed in to the same account can reach it.

## Choose where to work

| Place | What it needs today |
| --- | --- |
| [Mac](mac.md) | An Apple silicon Mac. The app sets up everything it needs itself; a Localix Account is for reaching this Mac from other devices. |
| [VS Code](vscode.md) | VS Code. The extension sets up what it needs on the same computer; a Localix Account is for Remote Access. |
| [Chrome](chrome.md) | Localix Code on the same computer. |
| [Obsidian](obsidian.md) | Obsidian 1.13 or later on a Mac with Apple silicon or on Linux, with localixd. |
| [Figma](figma.md) | Figma's desktop app on a Mac with Apple silicon, with localixd. |
| [Android](phone.md) | A 64-bit ARM phone. Agents run on a computer of your Localix Account, or [on the phone itself](phone.md#agents-on-the-phone) with no account. |
| [Web](web.md) | A browser and a Localix Account, with a computer of the account whose Remote Access is on. |

The Android app and the Web sign in to your Localix Account first, with GitHub or Google. The Mac app asks at its first start, and Continue Without an Account opens the window on this Mac alone. Each place but the Web then starts on the computer it sits on. Reaching another computer goes through your account, which [Connect another device](devices.md) describes.

## Install on a Mac

Download [`Localix-Code-macos.dmg`](https://github.com/localixai/localix-code/releases/latest/download/Localix-Code-macos.dmg), open it and drag the app to Applications. Or run one line in a terminal:

```sh
curl -fsSL https://raw.githubusercontent.com/localixai/localix-code/main/install.sh | sh
```

[Mac](mac.md) has the details: what the script checks, updates and building from source.

## Sign in and turn on Remote Access

Open the app and sign in with GitHub or Google, or press Continue Without an Account to work on this Mac alone and sign in later in Settings › Localix Account. Once you are signed in, it asks once about Remote Access: Turn On lets your phone and other browsers reach this Mac, and shows the address to open there, code.localix.ai, with a QR code of it. Not Now keeps it off; you can turn it on later in Settings › Computers › your Mac, or with Remote Access in the model picker. On your phone, open code.localix.ai, sign in with the same account and pick the Mac. There is no code to type and nothing to approve.

## On a server, or without the app

A computer without the desktop app (a VPS, a dedicated server, a spare machine at home or a Mac you only reach over SSH) gets the same thing from one line:

```sh
curl -fsSL https://dl.localix.ai/install.sh | sh -s -- --remote
```

![A Linux server’s terminal: localixd installed with one line and signing in with a code](../../public/shots/server.webp)

The installer starts localixd, turns Remote Access on and signs the computer in to your account. On a server with no desktop it prints a link and a code: open the link on any device where you are signed in and enter the code. On a desktop it opens the sign-in page instead. To sign in again later, run `localixd login --code`. `localixd remote on` turns Remote Access on; `localixd remote off` and `localixd remote status` do what they say.

## Open a project

Open Folder… (⌘O) opens a folder as a project. A project you come back to opens as you left it. [Projects and work sessions](projects.md) says what a project holds.

## Connect an agent

Start a work session with New Work Session (⌥⌘N). Its agent is one that runs on the computer, and you pick it and its model in the composer. An agent that is not installed yet is added from Settings › Agents, without a terminal. [Connecting agents](agents.md) has the rest.

## Finish one task

Ask for something small, such as "add a SAVE10 promo code to the cart and run the tests". The agent's chat sits beside the terminals and files it opens, and the files it changed show under its answer. Review them in Git in the side, or in [the editor](files.md).

Give the next task its own work session. Each one keeps its documents, and agents in different sessions work side by side. Sessions of one project share its files, so two agents can change the same file at once.
