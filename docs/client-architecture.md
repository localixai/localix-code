# Client architecture: one stack, three hosts

Status: accepted, 2026-12-12. Applies to every client of localixd in this repository: the page
(`apps/web`) in a browser and in its shell on the Mac and Android, Chrome's extension and Localix
Code for VS Code, and Localix Code for Obsidian.

## Decision

Localix has one client stack and three hosts: the page, which runs in a browser and in its Tauri
shell, and the extensions for Chrome, VS Code, Obsidian and Figma. A capability of a task (its chat, its changes,
its terminal, its questions) is written once, in the shared packages, and every host that can
show it gets it from there. A host adds only what its platform owns. There is one protocol, the daemon's
SDK, and one end-to-end transport to a machine through the relay.

The rules each package follows are in [typescript.md](typescript.md) (layers, S1–S24, commands)
and [ui.md](ui.md) (how the UI looks, moves and reads). This document decides the boundaries
between them and the hosts; it does not repeat them.

## Packages and what each may use

| Layer | Package                                     | Owns                                                                                                                                                                             | May use                                              |
| ----- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| 0     | `@localix-ai/localixd-sdk` (`localixd/sdk`) | The protocol: ACP v2 and `_ai.localix/*` types, method tables, decoders, `connect`, the JSON-RPC peer, the `Transport` interface                                                 | nothing of ours                                      |
| 0     | `packages/contracts`                        | The view model, ops, intents, the bridge between a host and its page, `ContextRef`                                                                                               | nothing                                              |
| 1     | `packages/patch`                            | Unified diffs, sans I/O                                                                                                                                                          | nothing                                              |
| 1     | `packages/view`                             | The view state's reducer and selectors                                                                                                                                           | contracts                                            |
| 1     | `packages/ui-kit`                           | The lab's design tokens (`tokens.css`, `--lx-*`) and the settings primitives every Localix surface shares; React a peer                                                          | nothing                                              |
| 1     | `packages/core`                             | The client, sans I/O: decoded messages, intents and host events in; state, view ops and effects out. Navigation, sync, cursors and recovery                                      | contracts, view, patch, the SDK's types and decoders |
| 2     | `packages/runtime`                          | A host's loop around the core: the effect table over the host's ports, the connection on any `Transport`, the `@` list                                                           | contracts, core, the SDK                             |
| 2     | `packages/transport-relay`                  | The end-to-end transport to a machine through the relay: pairing, the Noise channel, sealed frames, reconnect. Implements the SDK's `Transport`                                  | contracts, the SDK                                   |
| 2     | `packages/editor`                           | The code editor and the difference of two texts, for any page of the lab: all it needs comes by a prop. Its look is one sheet on the kit's tokens; React a peer                  | patch                                                |
| 2.2   | `packages/ui`                               | React: draws the view model, emits intents. The layout primitives                                                                                                                | contracts, view, ui-kit, editor                      |
| 2.5   | `packages/hands`                            | An agent's hands in a browser, with no platform: the in-page probe and its one build, the outline and refs, `interact` over a host's `PagePort`, the window tool's actions over `HandsPorts` | runtime (the window tool's types)                    |
| 2.5   | `packages/local-daemon`                     | localixd on this computer, for a host with Node beside it: found, installed from its signed release, kept current, started over stdio; what it says goes through the host's port | core, runtime, the SDK                               |
| 2.5   | `packages/fixtures`                         | Made-up typed data of the UI's states and the stories that play them, for development and tests only                                                                             | contracts, view, ui (types)                          |
| 3     | `apps/*`                                    | One host each: composition, the platform's adapters; `apps/catalog` is the stand the shared UI is proven on (TERM-119)                                                           | the packages above                                   |

`config/layers.cjs` is the one table of these edges; `scripts/check-layers.ts` and
dependency-cruiser hold it. A new package takes its row there first.

Forbidden, and checked where the table under Checks says so (the rest is held by review):

- `core`, `view`, `contracts` and `patch` use no DOM, React, network, timer or platform API.
- `ui` imports neither `runtime`, a transport, nor the SDK's connection: it never reaches the
  daemon except by an intent.
- `editor` names no session, project, file port or preference: what the product knows reaches it
  through `packages/ui/src/editor/code-editor.tsx`.
- `runtime` uses no React and no UI component.
- `transport-relay` holds no application logic: it carries frames.
- No app imports another app; no package imports an app.
- No product code takes `packages/fixtures`: only a dev page (`src/dev/`), the catalogue and
  tests do.
- The SDK is the only source of protocol types; there is no second ACP client and no second
  end-to-end implementation.

## State and the way an action travels

```
 ui (a click)          intent ──────────────▶ runtime ──▶ core.step(state, intent)
                                                          │ ops, effects
 ui ◀── view ops ◀── page store (view.apply) ◀────────────┤
                                                          ▼ effect `call`
                                          runtime ── Transport ──▶ localixd
 localixd ── notification ──▶ Transport ──▶ runtime ──▶ core.step(state, message)
```

The core owns the client's state; the page holds only what `view` derives from the ops it is sent,
so a page that opens gets a snapshot and the ops after it. The daemon owns the truth: sessions,
work, terminals, questions. Every list (sessions, projects, tasks) is a snapshot and its changes:
read whole on each connection, the changes that come meanwhile applied to what is read and the
list shown once, then kept current by the daemon's change notes; no list is caught up from a
cursor. A chat opens with its history in the `session/resume` answer (`replayFrom`
`_ai.localix/page`, `packages/core/src/page.ts`): its newest turns, or what came after the cursor
the core folded last, folded in one pass and shown in one `session.open`; every live update
follows that answer, so nothing falls between the two. Older history is read page by page as the
person scrolls up. An agent is not asked for a chat's history while a turn runs, as many would have
to end the turn to give it: a chat opened then may show only what localixd saw of it, and the rest
is read once the chat is at rest. What the core holds is in memory only; it is never inferred, and a
client that comes back asks the daemon again. A chat's queue is the daemon's too
(`_ai.localix/queue/*`): every prompt is put there, whether a turn runs or not, and the core shows
the queue it was last told.

What a person said to a chat is the one thing the core says again by itself: it is kept until the
daemon answers it, and said once more on the next connection, where the daemon knows it by its key.
These are the prompts not said to be taken (`packages/core/src/outgoing.ts`), what was asked of the
queue (`queue-ask.ts`, `queue-edit.ts`), and a stop, which has no answer, while the turn it was for
goes on (`prompts.ts`). A word to go on said again names the queue's `stands` of the first time, so it
undoes nothing that came after it. Any other change (a rename, an option) is not repeated. All of it
goes once the chat is open on the connection (`opening.ts`), since the daemon tells a client only of
the chats it opened; when a chat cannot be opened, its messages go back into the field with why, and
the next one asks for the chat again.

## Identity

A thing is named the same way on every host:

- a machine by its device id, `ai.localix/daemon.machine` in `initialize` (absent while it has no
  device key);
- a project by `(machine, projectId)`;
- a task by `(machine, projectId, workId)`; a task's chat is optional, one of its capabilities;
- a session by `(machine, sessionId)`, a terminal by `(machine, terminalId)`.

Routes, stores and caches key by these and never by a name or a path: two projects called `app` on
two machines are two projects.

## The hosts

Each host is a composition root. It gives the runtime its ports (`EffectPorts`, `ContextReaders`,
the optional intents of `HostIntents`) and a way to connect (`DaemonDeps.connect`). What a host can
do is derived from what it gives (`hostAbilities`): a page draws a control only for an ability the
host has. Nothing in a shared package asks which host it runs in; there is no `isMobile`,
`isDesktop` or `isWeb`.

|                     | The page in a browser                                                                 | The page in its shell (`apps/web/src-tauri`)                                                                                                                                     | Chrome                                          | VS Code                                    |
| ------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------ |
| Where it runs       | A browser tab, any machine                                                            | A window on the Mac, the app on an Android phone                                                                                                                                 | The extension's side panel                      | A webview beside the editor                |
| Reaches localixd by | `transport-relay` (any of the person's machines; this computer's loopback port first) | The Mac: its own localixd's socket, carried by the shell, and the account's other machines through it; the phone: the account's machines by `transport-relay`, its own servers by their loopback port                    | Native messaging (`localixd browsers`)          | stdio (`localixd acp`)                     |
| Owns                | URLs and history, browser storage, the account's sign-in                              | Each platform a strategy (`src/platform/`, `src/host/platform/`): the Mac's glass, windows, menu bar, notices and its localixd's keeper; the phone's edges, haptics and Back key | The tab as context, the extension's permissions | The editor, the workspace, its diff view   |
| Diff view           | the shared one                                                                        | the shared one                                                                                                                                                                   | the shared one                                  | the editor's own (`diff`, `changes` ports) |
| Terminal            | the shared view                                                                       | the shared view                                                                                                                                                                  | the shared view                                 | VS Code's terminal                         |

An app of the lab that is no host of its own takes the chat as a page: `apps/embed`, the same client
and ui in a frame. The app speaks to it over a port (`apps/embed/src/protocol.ts`): it carries
localixd's messages, names the programs that serve its tools, and offers the screen in front as a
`view`, an address only the app reads whose text it gives as the message is sent. Such an app has no
copy of the chat and no knowledge of its insides (Flowtrade is the first).

Obsidian's plugin (`apps/obsidian`) stands between the two extensions. It runs in Obsidian's window,
which has both a page and Node, so it takes the page client Chrome takes and starts `localixd acp`
as VS Code does (`packages/local-daemon`), one for each chat; it installs none, as the catalogue it
is listed in asks. The page is in a frame of the chat's
tab, so neither's styles reach the other; the plugin answers it over a port (`src/bridge.ts`). It
owns the vault: the open note as context, the top of the `@` list, where a `[[link]]` leads, and the
agent's tools over Obsidian's index. It has no diff view of its own and offers none.

Figma's plugin (`apps/figma`) is a page with neither Node nor an origin: Figma opens it in a frame
whose origin is `null`, beside a half of its own that alone reaches the file. It takes the page client
as Chrome does and reaches this computer's `localixd` on the loopback port by `transport-relay`,
paired once by a code, since nothing but a key of its own can say who such a page is. Its other half
answers it over messages (`src/bridge.ts`): the selection as context (a `view`), the design in words
and pictures and the layers drawn or changed as the agent's tools, and what it keeps between openings.

A native part (VS Code's diff view) draws the same state through an interface the shared stack
defines. It never carries its own copy of the logic behind it.

**The page's account.** The page's way in (`apps/web/src/host/account-gate.ts`) is written
against one port, `account-port.ts`: a signed-in session (its scope, how the relay is reached, the
account's machines, a socket held open, sign-out) and the way in around it (start a sign-in, read
an answer, the profile, forget). Two ways give it. The page in a browser holds no token: it asks
Localix Code's session service under its own origin and folder (`service-account.ts`,
`server/docs/SESSION.md`), and reaches the relay through the service's asks (`sessionAsks` of
`transport-relay`, `Reach` with `account`); the shell's page (the Mac, the phone) signs in itself
as a program and holds its own tokens (`token-account.ts` over `session.ts`, `Reach` with
`token`). Nothing past the port asks which one it has.

## Layout

One composition for every width: no phone and desktop twins of a screen or a component. The
layout is made of a few primitives with one job each (`Stack`, `Inline`, `Split`, `Pane`, `Grid`,
`Sheet`), never one primitive with many switches. Space, type, radii and sizes come from tokens on
a 4-point step; a raw size outside the tokens is a documented exception. A component adapts to the
space it is given (container queries); a media query is only for the system's preferences, input
and the host's surroundings. Diff, terminal and editor may scroll inside themselves; nothing else
scrolls sideways.

A layout is proven, not looked at once. A catalogue of states (empty, loading, long names and
paths, errors, refusals, disconnection) is built from SDK-shaped data, and every state is checked
in a real browser:

- geometry, asserted from element boxes: no horizontal overflow, no overlap of controls, no text
  cut off without an ellipsis (`fit.e2e.test.ts`);
- the keyboard: every control reached by Tab, its focus shown, and a name (`focus.e2e.test.ts`);
- at container widths 320, 380, 720 and 1024, and a narrow pane inside a wide window.

The primitives are `packages/ui/src/layout/layout.tsx` and `styles/layout.css`; sizes are named
(`Space`, `Column`) and mapped to tokens there. The catalogue is `apps/catalog`, on the typed
stories of `packages/fixtures`; its layout tests (`bun run test:layout`, Playwright) run every
story at container widths 320, 380, 720 and 1024. The details, and the checks that hold them, are
TERM-119.

### The small window

One feature in three parts, each with one name on both sides of the shell ([ui.md](ui.md), Over other apps):

| Name | What it is | The page | The shell |
| --- | --- | --- | --- |
| small window | The feature, and what Localix Code's own window has of it: the switch, the button, and the chat that goes on there and back here | `packages/ui/src/small-window/`, `tauri-small.ts` | `platform/macos/small.rs`, `small_*`, `small://` |
| spot | The window itself: a page of its own (`index.html?card=1`) with a store of its own | `packages/ui/src/small-window/spot/`, `apps/web/src/host/spot/`, `tauri-spot.ts` | `src/spot/`, which is any system's, `spot_*`, `spot://` |
| card | The system's panel that page stands in, behind the trait `Over` | | `platform/macos/over.rs`, `plugins/macos/src/card/` |

Spot draws all there is in its window, which is a clear strip at an edge of the screen: the shelf of sessions (`packages/ui/src/shelf/`), which knows nothing of the window it stands in, and the chat that comes out of that. The shell says
where the strip is and how far along it the shelf (`spot://place`), and is told what is drawn, and where (`spot_stands`, `spot_parts`). The system's leave to hear the microphone is the
voice's own (`voice/microphone-leave.ts`), since every window speaks.

## Moving the existing clients

Every host runs on the stack; each new shared capability lands in the packages and reaches them
one at a time. The former native macOS app and phone app are no hosts any more: the page and its
shell took their place, and they are kept on the branch `archive/old-apps` for reference. A thing
taken from them goes into the packages, never beside them.

The old web client of `localix-remote` is not migrated: nothing of it is taken. The new web app is
built in `apps/web` from the shared stack, and `transport-relay` is written new against the
daemon's link contract (`localixd/docs/link.md`) and its recorded vectors
(`localixd/crates/e2e/tests/fixtures/interop.json`).

## Checks

Each of these rules is held by a check, and each check is shown to catch a violation put in on
purpose before it is trusted; a rule above that is not in this table is held by review:

| Rule                                           | Check                                                                                               |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Package edges, no app-to-app import            | `config/layers.cjs`, `scripts/check-layers.ts`, dependency-cruiser                                  |
| No DOM, React, network or timers below layer 2 | dependency-cruiser rules per layer; `.oxlintrc.json` restricted globals; `scripts/check-timers.ts`  |
| One owner per UI primitive, no twin components | `packages/ui/tests/one-owner.test.ts`: one plain rule per class                                     |
| Tokens only                                    | `scripts/check-styles.ts`: a ratchet on raw px, a sheet's own scale, width media queries, `z-index` |
| Layout geometry and the keyboard               | the state catalogue in a real browser, in CI (`bun run test:layout`, TERM-119)                      |
