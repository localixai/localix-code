<!-- Made from site/content/docs/chrome.md: change that file, then run `bun run readmes`. -->

# Localix Code for Chrome

A chat beside the page you are on, in Chrome's side panel. Ask about the page, or let your agent work in it while you watch: fill a form, compare two pages, sort your tabs. The agents are your own, Claude Code, Codex or any ACP agent, and run on this computer through localixd.

![A coffee shop's checkout filled in by the agent, the promo code taken off the total, and the agent's report in Chrome's side panel](../../site/public/shots/chrome-form.webp)

The agent filled in the shop's checkout, applied the promo code and checked the new total. It stopped before Pay, as asked.

![A coffee's page beside the chat, where the agent answers with the page's recipe worked out for 20 grams](../../site/public/shots/chrome.webp)

The answer takes the recipe from the page and works it out for the coffee you have.

## Install

1. Install localixd, unless the Mac app or VS Code already did:

   ```sh
   curl -fsSL https://dl.localix.ai/install.sh | sh
   ```

   The installer lets every Chromium browser on this computer start localixd (`localixd browsers`).

2. Build the extension from [the repository](https://github.com/localixai/localix-code) with [Bun](https://bun.sh):

   ```sh
   git clone https://github.com/localixai/localix-code
   cd localix-code
   bun install
   bun run --cwd apps/chrome build
   ```

3. Open `chrome://extensions`, turn on Developer mode, press Load unpacked and choose `apps/chrome/dist`.

The extension is not in the Chrome Web Store yet.

It needs Chrome 123 or later, on a Mac with Apple silicon or on Linux.

## The side panel

Press the toolbar button on any page, or ⌘⇧L on a Mac and Alt+L elsewhere. A key another extension took is set at `chrome://extensions/shortcuts`. Chrome starts localixd for the panel, so there is no port, token or file to set, and it works only on this computer. If localixd is missing or too old, the panel shows one screen with what to do: on a Mac the app to download, with the command behind Install with Terminal instead, and on Linux the command to paste. It opens the chat as soon as localixd answers.

New Session, Session History and Settings are in the panel's corner.

## The page as context

The page the chat is beside is offered to the message as a chip: its address, its title and what you selected. Remove the chip to leave it out. Right-click a selection or a page for Ask Localix Code about…, and the chat opens with it in the draft. A page's chip brings that page to the front, or opens its address in a new tab.

## The agent in the page

The panel's agent reads the page as an outline where each control has a ref. It clicks, fills forms, picks options and waits for the text that shows something worked, by those refs or by a control's name. It also opens menus that show on hover, drags, attaches a file, answers the page's own dialogs, works in frames of other sites and goes on when you switch to another tab. It loads addresses in the tab the chat is beside, so you see each page it opens. When a second page helps, it opens one beside yours, in Chrome's split view where your Chrome has it, and closes it when done.

Ask it to tidy your tabs and it sees their titles and addresses, nothing inside them, and groups, names, folds or closes the ones you asked about. It never closes the tab the chat is beside.

The agent gives the page real clicks and keys through Chrome's debugger. While the agent acts, Chrome shows a bar at the top of its windows, "Localix Code started debugging this browser", and takes it away when the agent's turn ends. Cancel on the bar stops the agent in your browser until you write to it again. Reading the page in front of you shows no bar.

## Its own chats

What a page says is written by whoever made the page, so the panel's chats are kept apart from your projects. Each new chat starts in a folder of its own, `~/.localix/chrome/<date>-<time>-<tail>/`, and localixd gives the browser no shell, Git, folder browsing or device changes. The panel's history shows only these chats, and the Mac app, the web and VS Code do not show them.

## Chrome for the app's agents

The extension can also serve the app's agents, in tabs of their own, only while you allow it in the app's Settings. [Web pages in a work session](https://localix.ai/code/docs/browser#chrome-for-agents) says how.

## What it asks Chrome for

| Permission | Why |
| --- | --- |
| `sidePanel` | The chat beside a tab |
| `nativeMessaging` | Starting localixd on this computer, the only way the extension reaches it |
| `scripting` | Your selection, read only when a message carries the page, and the agent's reads and acts in its tabs |
| `debugger` | The agent's clicks, keys and screenshots in the tab it works in, held only while it acts |
| `webNavigation` | When a page the agent opened has loaded, and which tabs that page opened |
| `tabGroups` | Sorting your tabs into groups when you ask, and the group Localix for the app's agents |
| `contextMenus` | Ask Localix Code about… in the right-click menu |
| `storage` | What a right-click asks about, until the panel takes it |
| Every site | Reading and acting in the page wherever its tab has gone since the panel opened |

## Privacy

The extension has no telemetry, and its own code reaches no address on the network; a picture an answer shows from the web is loaded from its address. It talks only to the localixd that Chrome starts on this computer. [Its privacy policy](https://localix.ai/code/chrome/privacy) says what it reads and where that goes.

---

[This page in the docs](https://localix.ai/code/docs/chrome) · [How it is built](DEVELOPMENT.md) · [Changelog](https://github.com/localixai/localix-code/blob/main/CHANGELOG.md) · [MIT License](https://github.com/localixai/localix-code/blob/main/LICENSE)
