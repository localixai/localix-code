<!-- Made from site/content/docs/vscode.md: change that file, then run `bun run readmes`. -->

# Localix Code for VS Code

Claude Code, Codex or any ACP agent in a chat beside your code. The agent sees the file you have open, the lines you selected and the tests that fail. Localix Code is free and open source, and your agents work on the plans you already pay for.

![VS Code with cart.ts open and the Localix Code chat on the right, after the agent edited two files and ran the tests](https://raw.githubusercontent.com/localixai/localix-code/main/site/public/shots/vscode.webp)

The agent added a promo code to the cart, ran the tests and lists the files it changed, each with its diff and an Undo.

![Three moments of the chat in VS Code: a new session with what to start with; the @ list with open files, the selection and Git; and the agent asking to run the tests](https://raw.githubusercontent.com/localixai/localix-code/main/site/public/shots/vscode-chat.webp)

A new session offers the lines you selected, `@` attaches what the editor knows, and the agent asks before it runs a command.

## Get started

1. Install Localix Code from the [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=localix.localix-code). In an editor built on VS Code, take it from [Open VSX](https://open-vsx.org/extension/localix/localix-code).
2. Open the chat: Ctrl+Cmd+L on macOS, Ctrl+Shift+Alt+L on Linux.
3. Press Add a Coding Agent…, choose yours and sign in to it if it asks.

You need VS Code 1.96 or later on macOS or Linux, and a Mac needs Apple silicon. There is no Windows version yet. In a remote window (SSH, WSL, a container, Codespaces) your agents run on the remote machine, where the folder is.

## What you can do

- Ask about the code in front of you. The open file and your selection go with the message, and `@` adds problems, a terminal's last output, your Git changes, symbols, or a GitHub issue or pull request.
- Send a problem from where you found it: the light bulb on an error, a failed test in the Test Explorer, or the menu on a selection to explain it, review it or write its tests.
- Check every edit in the editor's own diff, one file or the whole turn, and undo what you do not want.
- Let the agent use the editor. It reads problems, definitions and types from your language servers, renames a symbol everywhere at once and works in terminals you can see.
- Get a commit message for the staged changes, written in the repository's style, with the sparkle in Source Control.
- Close the window while the agent works. It carries on, and the same chat is in the Mac app. With Remote Access on, it is on your phone too.

## What it installs

Your agents are started by [localixd](https://localix.ai/code/docs/vscode-reference#localixd), our open-source background program. If your computer does not have it, the extension downloads it from dl.localix.ai and checks the release's signature and SHA-256 hash before it installs anything. To install it yourself, turn off `localix.autoInstall`.

## Trust and privacy

Agents read, edit and run commands in your folder, so the extension works only in a folder you trust. It has no telemetry. What an agent sends its provider is up to that agent. You need a Localix Account only for Remote Access, which is off until you turn it on.

[Settings, commands and everything else](https://localix.ai/code/docs/vscode-reference) are in the docs.

---

[This page in the docs](https://localix.ai/code/docs/vscode) · [Changelog](https://github.com/localixai/localix-code/blob/main/CHANGELOG.md) · [MIT License](https://github.com/localixai/localix-code/blob/main/LICENSE)
