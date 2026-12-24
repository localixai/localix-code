# How Localix Code for Chrome is built

What a person is told of it is in [the README](README.md), made from the site's docs. `docs/` holds
what its store listing will say, the permissions and privacy page and the release checklist.

`bun install`, then `bun run --cwd apps/chrome build`; Chrome loads `apps/chrome/dist` (Load
unpacked). Its id is `nnpccconldndckkkfgjhnininfjmapfp`, fixed by the manifest's key; the one
the Chrome Web Store installs is `hpnkphckdijgfakclemldfecipodkole`.

It is also the browser of the app's agents: an agent in Localix Code's chat that opens a web page
opens it in your Chrome, in tabs of its own gathered in a tab group named Localix (`c:w1`, `c:w2`,
as the chat's window names them; `w1`, `w2` for another program's agent), in a window of their
own that opens behind yours: your windows, the tab in front of each and your focus stay as you
left them. Each program that calls keeps its own tabs, and none of them reaches
your other tabs: it cannot list, group or close them, and a screenshot is given only when it is
surely of its own tab (one taken while you switched tabs is refused). The extension's worker
serves them for as long as Chrome runs (`_ai.localix/browser/serve`, below).

The pages run only the extension's own scripts and reach no address (`content_security_policy`
in `src/manifest.ts`): localixd is a program Chrome starts, not a server the panel calls. Only
this extension may start it, since localixd's host file names its two ids alone. The text read from a page goes to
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
  `dist/hands/probe.js`) into a tab's isolated world by `chrome.scripting`, and `tab-frames.ts`
  into the frames of other sites; `page-port.ts` drives a tab as `interact` asks. `debug.ts` is
  the one place that names `chrome.debugger`, with the closed list of commands sent;
  `held-tabs.ts` holds a tab while the agent acts in it, lets it go, and takes Cancel on the bar
  as the person's word; `real-acts.ts`, `real-pointer.ts`, `real-keys.ts` and `real-upload.ts` are
  the acts; `page-watch.ts` what the page does meanwhile (requests it waits for, dialogs,
  downloads, and on this computer's own addresses its console). `tab-load.ts` follows a load by
  Chrome's events and `opened-tabs.ts` the tabs a page opens; an address loads in the chat's own
  tab (Chrome opens a side panel only on a person's click, so a new tab would have no chat), a
  second tab beside it (`tabs-chrome.ts`: split view, else the next tab), the person's tabs listed,
  grouped and closed on their word (`groups-chrome.ts`), and screenshots (`shot.ts`). `index.ts`
  joins them into the window tool's host; `src/panel/turn-hands.ts` ties what is held to the
  chat's turn.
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

Chrome's API is typed by `chrome-types`, generated from Chromium's own API descriptions, and the
debugger's protocol by `devtools-protocol`. The checks are the workspace's: `bun run check` at the
repository's root. The hands are checked in a real Chrome too, on pages written to be hard
(`tests/site/`): `bun run --cwd apps/chrome test:e2e` runs every case twice, with the tab in front
and with the person on another one, and asks the page itself what it saw. It needs Chrome for Testing
(`bunx playwright install chromium`) and takes about a minute.
