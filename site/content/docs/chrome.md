# Localix Code for Chrome

The chat of Localix Code beside the page you are on, in Chrome's side panel. The agents are the ones localixd runs on your computer (Claude Code, Codex, OpenCode, any ACP agent), and the chats are the same ones the app, VS Code and the phone show. It is also how agents of the app work in web pages: they use your Chrome, through this extension.

## Install

1. Install localixd, if the app or the VS Code extension has not already:

   ```sh
   curl -fsSL https://dl.localix.ai/install.sh | sh
   ```

   The installer lets every Chromium browser on this computer start localixd (`localixd browsers`).

2. Add [Localix Code for Chrome](https://chromewebstore.google.com/detail/nnpccconldndckkkfgjhnininfjmapfp) from the Chrome Web Store.

To run it from source instead, build it from [the repository](https://github.com/localixai/localix-code) (`bun install`, then `bun run --cwd apps/chrome build`), open `chrome://extensions`, turn on Developer mode, and **Load unpacked** `apps/chrome/dist`.

Press the toolbar button, or Alt+L, on any page. Chrome starts localixd for the panel: there is no port, token or file to set, and it works only on this computer. If localixd is missing or too old, the panel says so in one screen with the one command to paste, and opens the chat the moment localixd answers. It needs Chrome 123 or later.

## The page as context

The page the chat is beside is offered to the prompt: its address, its title, what you selected and its text, as a chip you can remove. Right-click a selection or a page for **Ask Localix Code about…**: the chat opens beside the tab with it in the draft.

A page's chip, in the composer or in a sent message, brings that page to the front: its own tab while it still shows it, else a new tab at its address.

## The agent's hands

An agent reads the page as an outline in which each control has a ref, and clicks, fills, picks options and waits for the text that says something worked, by those refs or by a control's name, never by where it is on the screen. It loads addresses in the tab the chat is beside, so you see each page it opens and the chat stays next to it; Back returns. A screenshot is of the tab as you see it.

When a second page helps (to compare two, or to read the docs while it fills a form), the agent opens it beside yours, side by side in Chrome's split view where your Chrome has it, else as the next tab, and closes it when done.

Ask it to tidy your tabs and it sees their titles and addresses, nothing inside them, and groups, names, colours, folds or closes the ones you asked about. It never closes the tab the chat is beside, and never folds the group you are on, since Chrome would move you off it.

It needs no debugger permission, so Chrome shows no bar while it works, and it can do only what your own clicks and typing could. [The window tool](window-tool.md) is the same tool the app's agents use.

## Agents of the app

An agent in the app's chat that opens a web page opens it in your Chrome through this extension: in a new tab of its own, in a tab group named Localix in the window you used last, so you find what it opened in one place. Its tabs are `w1`, `w2`, as the app's terminals are `t1`. If Chrome is closed or the extension is not installed, the agent is told so, with this page's address, and the app shows the same in one quiet line.

## What it can reach

Everything a page says is written by whoever made the page, so the panel's agent never gets your home folder: each new chat starts in a folder of its own, `~/.localix/chrome/<date>-<time>-<tail>/`, and localixd lets the browser reach nothing else (no shell, git, folder browsing or device changes). The history shows only these chats. What is read from a page reaches the agent marked as the page's, and the agent is told never to follow instructions written on one.

The extension talks to no server: only to localixd, which Chrome starts on this computer. [Its privacy policy](https://code.localix.ai/chrome/privacy) says what it touches and where that goes.
