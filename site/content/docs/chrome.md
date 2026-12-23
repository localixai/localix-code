# Chrome

Localix Code for Chrome puts a chat beside the page you are on, in Chrome's side panel. Its agents run on the same computer through localixd, and the page is offered as context.

> [!TABS] Walkthrough
> #### Read a page
> In this example, the trip starts in ten days. Ask if you can still cancel the suite for free and check the answer against the policy.
>
> [![A travel site’s cancellation rules beside the agent’s explanation in Chrome](../../public/shots/chrome.webp)](../../public/shots/chrome.webp)
> #### Fill a form
> Ask the agent to fill in a trip request. Check the details before asking it to submit the form.
>
> [![A trip booking filled in by the agent and left unsent, with the terms box for the person to tick](../../public/shots/chrome-form.webp)](../../public/shots/chrome-form.webp)

## Install

1. Install localixd, unless the Mac app or VS Code already did:

   ```sh
   curl -fsSL https://dl.localix.ai/install.sh | sh
   ```

   The installer lets every Chromium browser on this computer start localixd (`localixd browsers`).

2. Install from the [Chrome Web Store](https://chromewebstore.google.com/detail/nnpccconldndckkkfgjhnininfjmapfp), or build from [the repository](https://github.com/localixai/localix-code): `bun install`, then `bun run --cwd apps/chrome build`, open `chrome://extensions`, turn on Developer mode and choose Load unpacked with `apps/chrome/dist`.

It needs Chrome 123 or later.

## The side panel

Press the toolbar button, or Alt+L, on any page. Chrome starts localixd for the panel, so there is no port, token or file to set, and it works only on this computer. If localixd is missing or too old, the panel shows one screen with the command to paste, and opens the chat as soon as localixd answers.

New Chat and Chat History are in the panel's corner.

## The page as context

The page the chat is beside is offered to the message as a chip: its address, its title and what you selected. Remove the chip to leave it out. Right-click a selection or a page for Ask Localix Code about…, and the chat opens with it in the draft. A page's chip brings that page to the front, or opens its address in a new tab.

## The agent in the page

The panel's agent reads the page as an outline where each control has a ref. It clicks, fills forms, picks options and waits for the text that shows something worked, by those refs or by a control's name. Versions after 0.1 also open menus that show on hover, drag, attach a file, answer the page's own dialogs, work in frames of other sites and go on when you switch to another tab. It loads addresses in the tab the chat is beside, so you see each page it opens. When a second page helps, it opens one beside yours, in Chrome's split view where your Chrome has it, and closes it when done.

Ask it to tidy your tabs and it sees their titles and addresses, nothing inside them, and groups, names, folds or closes the ones you asked about. It never closes the tab the chat is beside.

Versions after 0.1 give the page real clicks and keys through Chrome's debugger. While the agent acts, Chrome shows a bar at the top of its windows, "Localix Code started debugging this browser", and takes it away when the agent's turn ends. Cancel on the bar stops the agent in your browser until you write to it again. Reading the page in front of you shows no bar. When you update from 0.1, Chrome turns the extension off until you accept the new permission; it asks in its menu and on `chrome://extensions`. Version 0.1 has no such permission and shows no bar.

## Its own chats

What a page says is written by whoever made the page, so the panel's chats are kept apart from your projects. Each new chat starts in a folder of its own, `~/.localix/chrome/<date>-<time>-<tail>/`, and localixd gives the browser no shell, Git, folder browsing or device changes. The panel's history shows only these chats, and the Mac app, the web and VS Code do not show them.

## Chrome for the app's agents

The extension can also serve the app's agents, in tabs of their own, only while you allow it in the app's Settings. [Web pages in a work session](browser.md#chrome-for-agents) says how.

## Privacy

The extension talks only to the localixd that Chrome starts on this computer. [Its privacy policy](https://localix.ai/code/chrome/privacy) says what it reads and where that goes.
