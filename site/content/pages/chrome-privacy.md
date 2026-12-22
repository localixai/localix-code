# Localix Code for Chrome: privacy policy

What the browser extension Localix Code for Chrome touches, and where it goes. In short: it talks only to localixd on your own computer, and Localix receives nothing from it. Last changed 2026-12-08.

## What it reads

- **The page the chat is beside**: its address and title, what you selected and its text, read when you send a message that carries the page, or when the agent of a chat you started reads it with its tool. Tabs the agent opened for itself are read the same way.
- **Your other tabs**: only their titles and addresses, and only when you ask the agent to group, sort or close them. Nothing inside them is read.
- **A selection you right-click** and choose **Ask Localix Code about…** for: kept in the browser's session memory until the panel takes it, seconds later, then removed.

It does not read your history, cookies, downloads, clipboard or passwords, and it does not use Chrome's debugger.

## Where it goes

Everything the extension reads goes to one place: localixd, the program Chrome starts on your computer by native messaging. localixd hands it to the coding agent you chose (such as Claude Code or Codex), which sends it to that agent's own model provider under your account with them, as it does when you use that agent anywhere else. Their policies apply to what they receive.

The extension's pages connect to no address on the network. Localix runs no server for it and collects nothing: no account, no analytics, no telemetry, no advertising. Nothing is sold or shared.

## What stays on your computer

Your chats are kept by localixd on your computer, in each chat's own folder under `~/.localix/chrome/`, until you delete them. The extension itself keeps nothing but the right-click's selection, for the seconds above.

## Limited Use

The use of information received from Chrome's APIs adheres to the Chrome Web Store User Data Policy, including the Limited Use requirements: it is used only for the extension's single purpose, the chat with your agents beside the page, and is never transferred, sold or used for anything else.

## Contact

Questions and reports: [an issue on GitHub](https://github.com/localixai/localix-code/issues). The source of the extension is in the same repository, under `apps/chrome`.
