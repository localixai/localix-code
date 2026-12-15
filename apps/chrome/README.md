# Localix Code for Chrome

The chat of Localix Code beside the page you are on. Open it from the toolbar, or with Alt+L, and
it sits beside that tab as the tab's own panel: the page it is on (its address, its title and what you
selected; the agent reads its text through its tools) is offered as the prompt's context, the way an editor offers its open file.
Right-click a selection or a page for **Ask Localix Code about…**, and the chat opens with it in
the draft. The agents are the ones localixd runs on your machine (Claude Code, Codex, any ACP
agent), the chats the same ones the app, the editor and the phone show.

![The chat beside a booking form: the agent filled it in and submitted it, and the page confirms the booking](docs/shots/form.jpg)

The agent can use the browser itself: read the page as an outline, fill a form, pick from a
type-ahead list, click, follow a link, open an address and take a screenshot, by the same `window`
tool the app's agents use. It works in the tab the chat is beside, so you see every page it loads
and the chat stays next to it; Back returns. When a second page helps (a policy to follow while it
fills a form, two pages to compare), it opens it beside yours, side by side in Chrome's split view
where your Chrome has it, else as the next tab, and closes it when done.

It never reads or acts inside your other tabs. When you ask it to tidy them it sees their titles
and addresses, and groups, names, colours, folds or closes the ones you asked about; a new group
with no colour asked takes one the window's other groups lack. It never closes the tab the chat is
beside, and never folds the group you are on, since Chrome would move you off it. It needs no
debugger permission, so Chrome shows no bar while it works. Everything it reads from a page is
marked as the page's, and it is told never to follow instructions written on one.

![The chat beside a page of cancellation rules: the agent answers from the page, the exception for suites included](docs/shots/page.jpg)

It is also the browser of the app's agents: an agent in Localix Code's chat that opens a web page
opens it in your Chrome, in tabs of its own gathered in a tab group named Localix (`c:w1`, `c:w2`,
as the chat's window names them; `w1`, `w2` for another program's agent), in a window of their
own that opens behind yours: your windows, the tab in front of each and your focus stay as you
left them. Each program that calls keeps its own tabs, and none of them reaches
your other tabs: it cannot list, group or close them, and a screenshot is given only when it is
surely of its own tab (one taken while you switched tabs is refused). The extension's worker
serves them for as long as Chrome runs (`_ai.localix/browser/serve`, below).

It is in the [Chrome Web Store](https://chromewebstore.google.com/detail/nnpccconldndckkkfgjhnininfjmapfp): `docs/` holds the listing, the permissions and privacy
page and the release checklist.

## Trying it

1. Build it: `bun install`, then `bun run --cwd apps/chrome build`. Chrome loads `apps/chrome/dist`.
2. In Chrome, open `chrome://extensions`, turn on Developer mode, and Load unpacked
   `apps/chrome/dist`. Its id is `nnpccconldndckkkfgjhnininfjmapfp`, fixed by the manifest's key.
3. Press the toolbar button, or Alt+L, on any page. The chat opens at once when localixd is installed:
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

| Permission        | Why                                                                                                                                                                                                   |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sidePanel`       | The chat beside a tab                                                                                                                                                                                 |
| `nativeMessaging` | Starting localixd on this computer, the only way the extension reaches it                                                                                                                             |
| `scripting`       | The page's selection, read only when a message carries the page; the agent's reads and acts in the tab beside the chat and in tabs it opened                                                          |
| `tabGroups`       | Your tabs sorted into groups when you ask the agent to; the group Localix for the app's agents' tabs                                                                                                  |
| `contextMenus`    | **Ask Localix Code about…** in the page's right-click menu                                                                                                                                            |
| `storage`         | What a right-click asks about, kept in the session's memory until the panel takes it                                                                                                                  |
| every site        | So the page can be read, and acted in, wherever the tab has gone since the panel opened; Chrome also tells an extension that may reach a page its address and title, so it needs no `tabs` permission |

`docs/permissions-and-privacy.md` says the same for the store, with where the data goes.

The pages run only the extension's own scripts and reach no address (`content_security_policy`
in `src/manifest.ts`): localixd is a program Chrome starts, not a server the panel calls. Only
this extension may start it, since localixd's host file names this extension's id alone. The text read from a page goes to
the agent marked as the page's, written by whoever made the page.

## How it is built

- `src/background.ts`, the service worker: opens the panel for the tab whose button, shortcut or
  right-click item was used (`asks.ts` keeps what a right-click asks about until the panel takes
  it), and serves the machine's browser.
- `src/machine/`, the machine's browser: the worker's own connection to localixd declares that it
  serves the window tool to the person's other clients (`_ai.localix/browser/serve`, when the
  daemon says `browser`) and answers their calls with the same tools a panel serves, in tabs of
  its own, kept apart per caller the daemon names (`callers.ts`, `ai.localix/caller`) and, on one connection, per chat (the scope in the request's `params._meta`, `ai.localix.code/scope`). It starts
  again when localixd ends, waiting longer after each failed try; the open native port also keeps
  the worker alive while Chrome runs.
- `src/panel/`, the side panel: the shared page client of `@localix-code/runtime`
  (`createPageClient`, the same one the phone runs) and the shared ui with its `ChatCorner`.
  `tab.ts` follows the tab and reads it; `intents.ts` answers what the panel does itself;
  `chat-folder.ts` makes each new chat its folder (`_ai.localix/files/mkdir`) before it starts;
  `agent-tools.ts` declares the panel's MCP server (`{"type":"acp"}`) and answers it with the
  `window` tool.
- `src/hands/`, the agent's hands in Chrome: the ports of `@localix-code/hands` (the shared
  package with the page probe, the order of an `interact`, the outline's changes, `steps`, the
  window tool's actions and its guide). `probe-link.ts` puts the probe (built into
  `dist/hands/probe.js`) into a tab's isolated world by `chrome.scripting`; `page-port.ts` drives
  a tab as `interact` asks; `tab-load.ts` follows a load; an address loads in the chat's own tab
  (Chrome opens a side panel only on a person's click, so a new tab would have no chat), a second
  tab beside it (`tabs-chrome.ts`: split view, else the next tab), the person's tabs listed,
  grouped and closed on their word (`groups-chrome.ts`), and screenshots by
  `tabs.captureVisibleTab` (`shot.ts`). `index.ts` joins them into the window tool's host.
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
