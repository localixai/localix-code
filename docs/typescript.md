# The TypeScript workspace

The guide for every change under `packages/` and `apps/`, the repository's TypeScript workspace:
the product's page (`apps/web`) and the shared packages it is built from, the extensions for VS
Code and Chrome, and the catalogue (the root `AGENTS.md` sends you here; the shell's Rust keeps
Rust's checks, and the daemon its own guide). Localix Code for VS Code is an extension that puts a person's coding agents
(Claude Code, Codex, any ACP agent they added) into VS Code and its forks, through `localixd`, the
Localix daemon on their machine: one Agent Client Protocol endpoint over every agent, with the
session list, history, permissions and usage. The extension is an ACP v2 client of the daemon and
nothing else; it speaks to no agent directly.

The workspace started (as the `localix-vscode` repository) from the Localix Lab TypeScript
monorepo template and meets the lab's engineering standard (`LS-` ids, `standard/README.md` in
the lab's workspace repository).

## How it is built

Which package owns what across the three hosts (the page, `apps/web`, in a browser and in its
shell; Chrome; VS Code), how a thing is named across machines, and the checks that keep one stack:
[client-architecture.md](client-architecture.md).

```
  daemon ── stdio (localixd acp, one JSON line each) ──┐
                                                       ▼
 apps/vscode/extension   adapters: the process, editors, diff view, webviews (the host's ports)
 packages/runtime        the loop around the core, the effect table, the SDK's connection
        │ decoded messages in, effects out          ▲ intents in, ops out
        ▼                                           │
 packages/core   sans I/O: the client. messages + intents + host events → state, ops, effects
   uses view (the reducer), patch (unified diffs), the SDK's types, decoders and readMeta
        │ ViewOp[] over postMessage                 ▲ Intent over postMessage
        ▼                                           │
 apps/vscode/page → packages/ui   React: draws contracts' view model, emits contracts' intents
```

The core keeps the view state by the same reducer the pages use (`packages/view`), so a page
that opens gets a `snapshot` and then the ops after it. The ui never sees the wire.

**The protocol is `@localix-ai/localixd-sdk`'s**, the daemon's own client (`localixd/sdk`): ACP v2
and `_ai.localix/*` types, method tables and decoders generated from the daemon's schemas, the
JSON-RPC peer, `connect` and `readMeta`. The workspace keeps no copy of any of it.
`packages/local-daemon/src/` holds the edge: `daemon-process.ts` starts `localixd acp` with the
SDK's `stdioTransport` (wire order, the stop sequence stdin, `SIGTERM`, `SIGKILL` and the window
flag are the SDK's); the transport is the host's, so a refused connection leaves the process to
`stop`. The connection is every host's, in `packages/runtime/src/link.ts`: `watched` only adds the
end's report (a transport starts once), and `DaemonLink` calls `connect` (initialize, the protocol
check), carries the core's `call`, `abandon`, `tell` and `reply` out and the answers, the daemon's
questions and its notifications back as events. The core's side of that is `packages/core/src/link.ts`: which questions and
notifications it takes, each typed by the SDK's tables. The core judges the `initialize` answer
with the SDK's `checkInitialize` and tells an open union's variants apart with its `isKnown*`
guards (`knownTag` in `packages/core/src/wire.ts`), so each registry covers every variant the SDK
knows. The daemon's `ai.localix/*` keys are read only with the SDK's `readMeta` (`metaOf`); the
extension writes no `_meta` key of its own, since the daemon passes none on.

**The SDK is this repository's `localixd/sdk`**, which every workspace takes as `workspace:*`. A
change to it and the clients that use it is one commit.

**Context is one protocol, which each host fills with what it has.** A chip is a `ContextRef`
(`packages/contracts/src/context.ts`), one kind per thing a prompt can take; the page draws it
(`packages/ui/src/composer/ref-face.ts`) and never reads it. When the prompt goes,
`resolveDraft` (`packages/runtime/src/resolve-draft.ts`) turns each chip into what the agent
gets through the host's `ContextReaders`: a host gives a reader for each kind it can read, and a
kind with no reader is not offered (`readableContext`). The `@` list is built of the runtime's
rows and levels (`packages/runtime/src/mentions/`: a level is a scope string, `scope.ts`, and
its crumb), which each host lists from its own sources. What the composer offers by itself is
the focused editor's file or selection (`editor`), else what the host says the chat sits beside
(`sight`, any chip: Chrome's tab, the app's open card or terminal, VS Code's terminal). A new
kind of context is a kind in the contract, a face, a resolver and its reader, and rows where a
host lists it: the type checker names every table that must take it; nothing else changes in a
host that does not read it.

## Layout

| Path                       | Layer | What it is                                                                                                                                                                                                                                                                       |
| -------------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/contracts`       | 0     | Brands, the view model, ops, the bridge (host ↔ page), decoders, and the `window` tool's contract every host serves (`window-tool.ts`)                                                                                                                                           |
| `packages/patch`           | 1     | Unified diffs: parsed into hunks, applied forward and back, sans I/O                                                                                                                                                                                                             |
| `packages/view`            | 1     | The view state's reducer: `apply(state, op)`, and selectors the ui draws by                                                                                                                                                                                                      |
| `packages/ui-kit`          | 1     | The lab's design tokens (`tokens.css`, `--lx-*`) and the settings primitives every Localix surface shares: sections and rows, one layout for every width. Plain CSS, React a peer; the Platform's cabinet takes it too (PLT-017)                                                 |
| `packages/core`            | 1.5   | The client: `step(state, input) → { state, ops, effects }`, sans I/O                                                                                                                                                                                                             |
| `packages/runtime`         | 2     | A host's loop around the core, its effect table, the connection to localixd, the `@` list's rows and their order, the `window` tool over a host's port (its listing, the workspace's state lines)                                                                                |
| `packages/transport-relay` | 2     | The link to a machine through the relay, for a page, and to this computer's own by a pairing code: its formats, the handshakes and the transports; pure but for `browser/`, which holds WebCrypto                                                                                |
| `packages/editor`          | 2     | The code editor (find and replace, languages, a host's mistakes and hints) and the difference of two texts, for any page of the lab: it knows no session, project or disk. One plain sheet on the kit's tokens, React a peer; packed for apps outside this repository            |
| `packages/ui`              | 2.2   | React components, motion, flowdown for Markdown; its tokens are the kit's                                                                                                                                                                                                        |
| `packages/program`         | 1     | Programs an agent writes: plain JavaScript read (`acorn`), checked whole before the first step and evaluated a step at a time over what it is given, each call waited for where it stands; held against the real engine by the tests, sans I/O and with no `eval`, which a page's CSP forbids |
| `packages/hands`           | 2.5   | An agent's hands with no platform: programs in the apps of a person's computer (`program/`, `commands/`), and a browser's: the in-page probe (built once by `src/build`, a Vite plugin every host's config uses), the outline and refs, `interact` over a host's `PagePort`, the window tool's actions over `HandsPorts`; Chrome and the Mac's own pages give the ports |
| `packages/fixtures`        | 2.5   | Made-up typed data of the ui's states and the stories that play them: the dev page, the catalogue and tests take it, no product code does                                                                                                                                        |
| `apps/vscode/extension`    | 3     | The VS Code host: the daemon's process, editors, diff view, webviews                                                                                                                                                                                                             |
| `apps/vscode/page`         | 3     | The page inside a webview: the bridge to the host, mounting the ui                                                                                                                                                                                                               |
| `apps/obsidian`            | 3     | Obsidian's plugin: the page client with the vault as its folder, the page in a frame beside the notes, localixd started as VS Code starts it                                                                                                                                     |
| `apps/figma`               | 3     | Figma's plugin: the page client in Figma's frame, paired with this computer's localixd by a code (`transport-relay`), and the half at the file that reads its layers                                                                                                             |
| `apps/chrome`              | 3     | Chrome's extension: the chat in a side panel beside a tab, the page as context, the same page client as `apps/web`'s                                                                                                                                                             |
| `apps/web`                 | 3     | The product's page, in a browser and in its Tauri shell (`src-tauri`, the Mac and Android): the account's machines through the relay, the Mac's own localixd, each platform a strategy (`src/host/platform/`)                                                                    |
| `apps/catalog`             | 3     | The stand the shared ui is proven on: the fixtures drawn, for development and the layout tests only, never shipped                                                                                                                                                               |
| `config/layers.cjs`        |       | Which workspace may depend on which: the one table                                                                                                                                                                                                                               |
| `scripts/*.ts`             |       | The workspace's checks                                                                                                                                                                                                                                                           |

## Commands

- `bun install` at the repository's root: installs the workspace and wires its git hooks
  (lefthook, through `prepare`). Every command below runs there too.
- `bun run check:static`: every gate and the types, seconds; the pre-push hook runs it.
- `bun run check`: `check:static`, then the tests: before a change is called done and before a tag.
  The tests run in five processes at once, so a file stands alone: what it needs of a page it opens
  itself (`tests/support/page.ts`), and leans on nothing another file left behind.
- `bun run test:layout`: the shared ui's layout in a browser (`apps/catalog`, Playwright);
  `LAYOUT_CHROME=1` runs it on the installed Chrome instead of Playwright's own. It is run on a
  Mac, whose font is the product's, by the person making the change; `bun run check` needs no
  browser.
- The page's end-to-end tests are `apps/web`'s (`tests/e2e`, its `playwright.config.ts`), each
  run by a script of its own; `bun test` leaves every `*.e2e.test.ts` to Playwright (`bunfig.toml`).
- `bun run test:link`: the link's cryptography and store (`packages/transport-relay`) in
  Chromium, Firefox and WebKit, on an empty page of its own origin; run with the layout, on a
  Mac.
- `bun run test:relay`: a real page at a real daemon behind the relay (`server/`'s, in the rig; `apps/web/tests/e2e/rig`,
  TERM-118): cargo builds `localixd` and its `web-rig` first, so it needs Rust; the link's run
  leaves these tests out.
- `bun run test:preview` and `bun run --cwd apps/web test:app`: the preview with its test
  machines (`tests/e2e/preview`), and the app's own page with no machine to reach
  (`tests/e2e/app`); `bun run --cwd apps/web audit:web` is the Web's design audit.
- `bun run bench:relay`: the relay's timings on the same rig (`apps/web/tests/e2e/bench`,
  TERM-118 E6.5), in Chromium, with the daemon built for release and the page's code for
  production, on the local network and with 50 ms more round trip: a task opened cold and
  again, a change from one device to another, a key to its echo in the terminal, and the whole
  return after a drop, each timed inside the page; p50, p95, p99, the greatest and the
  failures, against each budget, into JSON (`BENCH_OUT`, else `apps/web/test-results/bench`).
  It fails only on a broken guarantee (a change lost or applied twice, a second terminal), not on
  a budget; `BENCH_QUICK=1` takes three tries of each, to try the bench itself.
- `bun run --cwd apps/chrome test:e2e`: the agent's hands in a real Chrome with the extension's own build, on
  pages written to be hard (`apps/chrome/tests/site`), each case with the tab in front and with the person
  on another one; run after a change to `packages/hands` or `apps/chrome/src/hands`. It needs Chrome for
  Testing (`bunx playwright install chromium`) and about a minute.
- `bun run check:full`: `check`, `test:layout`, `test:link`, then `test:relay`: the whole run on a machine with
  a browser and Rust.
- `bun test <file>`: one test file.
- A protocol raise is the SDK's: the contract changed in `localixd`, `localixd/sdk` generated anew,
  then what the types it changes ask for here.
- `bun run build`: the page (Vite) and the extension (esbuild) into `apps/vscode/extension/dist/`.
- `bun run package`: a `.vsix` in `apps/vscode/extension/`.
- `apps/vscode/extension/scripts/e2e-twin.sh`: this tree's extension and localixd in a real VS Code
  in a twin (localix-twin 0.2.0 or later, its ready image), on the run's demo project
  (`apps/vscode/extension/e2e/project.json`) made a repository with changes, a branch and a remote
  whose address holds a password, the chat's agent the run's stand-in (`e2e/agent`). It fails when the extension logs an error or the password is found
  in the daemon's or VS Code's files, and pictures the window into `target/e2e/vscode.png`;
  `TWIN_KEEP=1` leaves the twin up with VS Code open, to drive it (`twin click`, `twin type`,
  `twin screenshot`). Run it after a change a person sees in the editor and look at the picture.

## Rules

Each rule has a local id and the lab's. "Checked by" names what holds it; **review** means nothing
does yet, and a reviewer holds it.

| Id  | Lab id                          | Rule                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Checked by                                                                        |
| --- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| S1  | LS-ARCH-1                       | Every workspace has a place in `config/layers.cjs`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `scripts/check-layers.ts`                                                         |
| S2  | LS-ARCH-2, LS-DEP-1             | A workspace depends only on lower workspaces it `uses` and the npm packages it lists.                                                                                                                                                                                                                                                                                                                                                                                                                                     | `scripts/check-layers.ts` (manifests), dependency-cruiser (imports)               |
| S3  | LS-ARCH-3                       | No import cycle.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | dependency-cruiser `LS-ARCH-3-no-cycle`, oxlint `import/no-cycle`                 |
| S4  | LS-CORE-1, LS-CORE-3            | Layers below 2 import no runtime built-in and name no runtime, clock, randomness, timer or DOM.                                                                                                                                                                                                                                                                                                                                                                                                                           | dependency-cruiser `LS-CORE-1-no-runtime`; `scripts/check-quality.ts` (`core-io`) |
| S5  | LS-TYPE-3                       | No `switch` and no kind compared to a string: a registry typed over the union.                                                                                                                                                                                                                                                                                                                                                                                                                                            | `scripts/check-quality.ts` (`switch`, `kind-literal`)                             |
| S6  | LS-TYPE-4                       | A closed set is one `as const` array and its union; no TS `enum`.                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `scripts/check-quality.ts` (`ts-enum`)                                            |
| S7  | LS-TYPE-2                       | Ids are brands made only by their constructors in `contracts/src/brand.ts`.                                                                                                                                                                                                                                                                                                                                                                                                                                               | **review**                                                                        |
| S8  | LS-GATE-6                       | A rule the code does not meet yet is a ratchet whose baseline only shrinks.                                                                                                                                                                                                                                                                                                                                                                                                                                               | `scripts/ratchet.ts`                                                              |
| S9  | LS-EVT-1                        | No periodic timer without its listed reason: the daemon's events drive everything. A test waits for what it asserts (`tests/support/until.ts`), never for a number of milliseconds.                                                                                                                                                                                                                                                                                                                                       | `scripts/check-timers.ts`; `scripts/check-quality.ts` (`test-sleep`, a ratchet)   |
| S10 | LS-EVID-2, LS-EVID-8, LS-REPO-3 | Tests live in their workspace's `tests/`, named for their kind; none focused or switched off.                                                                                                                                                                                                                                                                                                                                                                                                                             | `scripts/check-test-layout.ts`                                                    |
| S11 | LS-EVID-3, LS-EVT-2             | The reducer, the core's fold and the patch agree with models; snapshot + ops rebuilds the state.                                                                                                                                                                                                                                                                                                                                                                                                                          | `*.property.test.ts` (fast-check) in `view`, `core`, `patch`                      |
| S12 | LS-REPO-1, LS-DOC-3             | At most 300 lines of code a file; every file opens with a `/**` header.                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `scripts/check-files.ts`; oxlint `max-lines`                                      |
| S13 | LS-REPO-2, LS-TYPE-6            | At most 80 lines a function, 4 parameters, depth 4, complexity 15.                                                                                                                                                                                                                                                                                                                                                                                                                                                        | oxlint                                                                            |
| S14 | LS-ERR-1, LS-TS-2               | No `any`, no non-null assertion, no floating promise; the lab's format.                                                                                                                                                                                                                                                                                                                                                                                                                                                   | oxlint `--type-aware`, oxfmt                                                      |
| S15 | LS-TS-1                         | `tsconfig.json` is strict, with `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`.                                                                                                                                                                                                                                                                                                                                                                                                                              | `tsc -p tsconfig.json`                                                            |
| S16 | LS-DEP-2, LS-DEP-5              | Exact versions and a committed `bun.lock`; no unused file, export or dependency.                                                                                                                                                                                                                                                                                                                                                                                                                                          | `bunfig.toml`; knip                                                               |
| S17 | LS-GATE-1, LS-GATE-3, LS-GATE-4 | The hooks call `check:static` and a person `check`, nothing of their own; CI only releases.                                                                                                                                                                                                                                                                                                                                                                                                                               | `lefthook.yml`                                                                    |
| S18 | LS-TS-3                         | Input from outside (the wire, a page's message) is parsed at the edge; the core takes parsed types.                                                                                                                                                                                                                                                                                                                                                                                                                       | the SDK's decoders (wire), `contracts` decoders (pages); **review**               |
| S19 | LS-TYPE-1, LS-EVID-6            | The wire's types, tables and decoders are `@localix-ai/localixd-sdk`'s, never kept or typed here.                                                                                                                                                                                                                                                                                                                                                                                                                         | `config/layers.cjs` (no protocol workspace); **review**                           |
| S20 | LS-ARCH-2                       | The ui draws only `contracts`' view model and emits only its intents; it never sees the wire.                                                                                                                                                                                                                                                                                                                                                                                                                             | `config/layers.cjs` (ui does not use `core` or the SDK)                           |
| S21 | product rule                    | The extension speaks only to `localixd`. No agent is spawned, named or branched on (localixd D1).                                                                                                                                                                                                                                                                                                                                                                                                                         | **review**                                                                        |
| S22 | product rule                    | A turn ends only by the person's cancel. Closing a panel or VS Code never cancels one.                                                                                                                                                                                                                                                                                                                                                                                                                                    | `packages/core/tests` (turns)                                                     |
| S23 | product rule                    | One look: colors come from the host's theme through `--lx-*` tokens, never a literal in a component; the ui's tokens name no host (`apps/vscode/page/src/editor-theme.css` is the editor's).                                                                                                                                                                                                                                                                                                                              | `packages/ui/tests/tokens.test.ts`, `apps/vscode/page/tests/editor-theme.test.ts` |
| S24 | LS-GATE-6                       | One owner per class: a class's plain rule is written in one stylesheet. A control reuses the primitive that exists (search the sheets first) and never draws a copy beside it. Checked by `packages/ui/tests/one-owner.test.ts`, a ratchet whose list of owed fixes only shrinks.                                                                                                                                                                                                                                         |
| S25 | LS-GATE-6                       | A button is never a hue and never bold, in every product: the primary is the text's own colour with the ground on it (`look="ink"`, the app's `--accent`, which is that colour), never a host's button colour (an editor theme's blue), and every button is the weight of the text around it. One way back from a place gone into: the head's Back and its path (`controls/crumb-path.tsx`), never a second Back beside it. Checked by `packages/ui/tests/button-face.test.ts` across every stylesheet of the repository. |

The whole standard: `standard/README.md` in the lab's workspace repository.

## Conventions

- English only in code, comments, docs and commits; comments say what a thing is and why.
- No outside project is named in code, docs or commits.
- A behaviour change updates the extension's `README.md` and `CHANGELOG.md` (`[Unreleased]`), in
  `apps/vscode/extension/`.
- Commit only when asked; never `--no-verify`.
