# Localix Code for Chrome

The chat of Localix Code beside the page you are on. Open it from the toolbar and it sits beside
that tab as the tab's own panel: the page it is on (its address, its title, what you selected and
its text) is offered as the prompt's context, the way an editor offers its open file. The agents
are the ones localixd runs on your machine (Claude Code, Codex, any ACP agent), the chats the same
ones the app, the editor and the phone show.

The agent can use the browser itself: read the page as an outline, fill a form, click, follow a
link, open an address and take a screenshot, by the same `window` tool the app's page tabs use.
It works in the tab the chat is beside, so you see every page it loads and the chat stays next to
it; Back returns. It never reads or acts inside your other tabs, but when you ask it to tidy them it
sees their titles and addresses and sorts them into tab groups (a name, a colour, folded or not).
A group you are on is never folded, since Chrome would move you off it. It needs no debugger
permission, so Chrome shows no bar while it works. Everything it reads from a page is
marked as the page's, and it is told never to follow instructions written on one.

It is in development and not in the Chrome Web Store.

## Trying it

1. Build it: `bun install`, then `bun run --cwd apps/chrome build`. Chrome loads `apps/chrome/dist`.
2. In Chrome, open `chrome://extensions`, turn on Developer mode, and Load unpacked
   `apps/chrome/dist`. Its id is `nnpccconldndckkkfgjhnininfjmapfp`, fixed by the manifest's key.
3. Press the toolbar button on any page. The chat opens at once when localixd is installed:
   Chrome starts it for the panel (native messaging), so there is no port, token or file to set,
   and it works only on this computer. New Chat and Chat History sit in the panel's corner.

   What a page says to the agent is written by whoever made the page, so the panel's agent never
   gets your home folder: each new chat starts in a folder of its own,
   `~/.localix/chrome/<date>-<time>-<tail>/`, and localixd lets the browser reach nothing else
   (it is the device `browser`, not `local`: no shell, git, folder browsing or device changes).
   The history shows only these chats.

   A page's chip, in the composer or in a sent message (also in a chat opened again), brings the
   page to the front: its own tab while it still shows the page, else a tab that does, else a new
   tab at its address. Only web addresses are ever opened.

   When localixd is not installed, the panel shows one screen in plain words with one command to
   paste into Terminal (`curl -fsSL https://dl.localix.ai/install.sh | sh`, or with npm
   `npm i -g localixd && localixd browsers`) and how to open Terminal. The installer lets every
   Chromium browser here start localixd (`localixd browsers`). The panel tries again by itself
   whenever you come back to it, and when you press Done, and opens the chat the moment localixd
   answers. A localixd that is too old to start for a browser gets the same screen, saying to
   update it.

It needs Chrome 123 or later.

## What it asks Chrome for

| Permission | Why |
| --- | --- |
| `sidePanel` | The chat beside a tab |
| `nativeMessaging` | Starting localixd on this computer, the only way the panel reaches it |
| `tabs` | The tab's address and title as they change, for the page chip |
| `scripting` | The page's selection and text, read only when a message carries the page |
| every site | So the page can be read, and acted in, wherever the tab has gone since the panel opened |
| `tabGroups` | Your tabs sorted into groups when you ask the agent to |

The pages run only the extension's own scripts and reach no address (`content_security_policy`
in `src/manifest.ts`): localixd is a program Chrome starts, not a server the panel calls. Only
this extension may start it, since localixd's host file names this extension's id alone. The text read from a page goes to
the agent marked as the page's, written by whoever made the page.

## How it is built

- `src/background.ts`, the service worker: opens the panel for the tab whose button was pressed.
  It holds no connection and no timer.
- `src/panel/`, the side panel: the shared page client of `@localix-code/runtime`
  (`createPageClient`, the same one the phone runs) and the shared ui with its `ChatCorner`.
  `tab.ts` follows the tab and reads it; `intents.ts` answers what the panel does itself;
  `chat-folder.ts` makes each new chat its folder (`_ai.localix/files/mkdir`) before it starts;
  `agent-tools.ts` declares the panel's MCP server (`{"type":"acp"}`) and answers it with the
  `window` tool.
- `src/hands/`, the agent's hands: the app's page probe (`apps/desktop/src/browser/probe`, built
  into `dist/hands/probe.js`) injected into a tab's isolated world by `chrome.scripting`, and
  around it the order of an `interact` (fill, select, click by ref or name, keys, wait, read),
  the outline's changes since the last whole read, `steps`, an address loaded in the chat's own
  tab (Chrome opens a side panel only on a person's click, so a new tab would have no chat), and
  screenshots by `tabs.captureVisibleTab`. The pure parts are tested apart from Chrome.
- `src/native/`, the connection: `port.ts` starts localixd with `chrome.runtime.connectNative`
  and makes the port the SDK's transport once localixd said hello (the person's home and its
  version); `pieces.ts` cuts an ACP line into the pieces native messaging carries, at most 128 KiB
  each, and joins them again (localixd's docs/protocol.md, "A browser on this machine").
- `src/setup/`, the screen while localixd does not answer: `words.ts` what it says for each
  problem (not installed, not allowed for this browser, too old), `setup-screen.tsx` the screen
  and its tries.
- `src/manifest.ts`, the manifest as typed data; the build writes `dist/manifest.json` from it.
  It is held to SchemaStore's schema of the manifest as well (`schema/README.md`), whose type
  flowapi generates into `src/generated/` (`bun run gen`).

Chrome's API is typed by `chrome-types`, generated from Chromium's own API descriptions. The
checks are the workspace's: `bun run check` at the repository's root.
