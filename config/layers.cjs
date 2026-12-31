/**
 * The layer map (LS-ARCH-1): the single source of which workspace may depend on which. Read by
 * `scripts/check-layers.ts` (package manifests) and `config/dependency-cruiser/layers.cjs`
 * (imports). A workspace missing from this map fails both checks, so a new one takes its place
 * here first.
 *
 * Layers, lowest first. A workspace may depend only on workspaces of a lower layer that it lists
 * in `uses`, and only on the npm packages it lists in `npm` (`'*'`: any, for an app).
 *
 *   0 contracts   our own shapes: brands, the view model, the bridge, decoders  no dependency
 *   1 view        the view model's reducer: ops applied to a state, sans I/O    contracts
 *   1 patch       unified diffs parsed and applied, sans I/O                    nothing
 *   1 ui-kit      the lab's tokens and the primitives every surface shares     nothing (React
 *                 (settings, their navigation and pages), plain CSS on `--lx-*`;  is a peer)
 *                 the Platform's cabinet takes it too (PLT-017)
 *   1.5 core      the client: the daemon's decoded messages and intents in,      contracts,
 *                 state, view ops and effects out; sans I/O (LS-CORE-1)          view, patch
 *   2 runtime     a host's loop around the core, the effect table over its     contracts, core
 *                 ports, the connection to localixd on any transport
 *   2 transport-  the link to a machine through the relay, for a page: its      contracts
 *     relay       formats, the handshake and the transport
 *   2 editor      the code editor and the difference of two texts, for any      patch (React is
 *                 page of the lab: no session, no project, no disk; its look    a peer)
 *                 is one sheet on the ui-kit's tokens (packed for hosts
 *                 outside this repository)
 *   2.2 ui        React components that draw the view model and emit intents   contracts, view,
 *                                                                                  ui-kit, editor
 *   2.5 hands     a browser's hands with no platform: the in-page probe, the    runtime (its
 *                 outline and refs, interact over a page's port, the window      window tool's
 *                 tool's actions over a host's ports, steps, guide               types)
 *   2.5 local-    localixd on this computer, for a host with Node beside it:     contracts, core,
 *     daemon      found, installed, kept current and started over its stdio       runtime
 *   2.5 fixtures  made-up typed data of the ui's states, for development and   contracts, view,
 *                 tests only: no product code takes it (the catalogue, the       ui (its types)
 *                 editor's dev page and tests do)
 *   3 extension   apps/vscode/extension: the VS Code host (process, editors,   contracts, view,
 *                 webviews); the composition                                    core, runtime,
 *                                                                               local-daemon
 *   3 obsidian    apps/obsidian: the notes app's plugin: the page client with   contracts, view,
 *                 the vault as its folder, and the page in a frame beside the    core, runtime,
 *                 notes                                                         local-daemon, ui
 *   3 figma       apps/figma: the design app's plugin: the chat in its window,     contracts,
 *                 paired with this computer's localixd by a code, and the        runtime,
 *                 file's layers read for the agent                              transport-relay,
 *                                                                               ui
 *   3 vscode-page apps/vscode/page: the page inside a webview, the bridge to    contracts, ui,
 *                 the host and the ui                                           fixtures (dev)
 *   3 chrome      apps/chrome: the browser's extension, the chat in a side      contracts,
 *                 panel beside a tab (the same page client as apps/web's)       runtime, ui,
 *                                                                               hands
 *   3 embed       apps/embed: the chat as one page for another of the lab's       contracts,
 *                 apps, in a frame; the app gives the way to localixd, what      runtime, ui
 *                 is on its screen and its tools over a port
 *   3 web         apps/web: the product's page, in a browser and in its Tauri   contracts,
 *                 shell, reaching the account's machines through the relay      runtime,
 *                 (the page client on a relay transport, one per machine); the  transport-relay,
 *                 hands composed with the Mac's pages                           ui, view, hands
 *   3 catalog     apps/catalog: the stand the shared ui is proven on            ui, editor,
 *                                                                                  fixtures
 *
 * The wire is `@localix-ai/localixd-sdk`'s: its types, decoders and `readMeta` (no I/O) in the core,
 * its `connect` and JSON-RPC peer in the runtime, on the transport each host opens. The ui never
 * sees the wire: it draws `contracts`' view model and speaks `contracts`' bridge.
 */
const SCOPE = '@localix-code/'

module.exports = {
  [`${SCOPE}contracts`]: { dir: 'packages/contracts', layer: 0, uses: [], npm: [] },
  [`${SCOPE}patch`]: { dir: 'packages/patch', layer: 1, uses: [], npm: [] },
  [`${SCOPE}program`]: { dir: 'packages/program', layer: 1, uses: [], npm: ['acorn'] },
  [`${SCOPE}view`]: { dir: 'packages/view', layer: 1, uses: [`${SCOPE}contracts`], npm: [] },
  [`${SCOPE}core`]: {
    dir: 'packages/core',
    layer: 1.5,
    uses: [`${SCOPE}contracts`, `${SCOPE}view`, `${SCOPE}patch`],
    npm: ['@localix-ai/localixd-sdk'],
  },
  [`${SCOPE}runtime`]: {
    dir: 'packages/runtime',
    layer: 2,
    uses: [`${SCOPE}contracts`, `${SCOPE}core`],
    npm: ['@localix-ai/localixd-sdk'],
  },
  // The link to a machine through the relay, for a page (TERM-118): formats, cryptography's port
  // and WebCrypto, the handshake, the transport. Inside it, `protocol/`, `crypto/`, `noise/` and
  // `core/` are pure and `browser/` holds the platform (`.dependency-cruiser.cjs`).
  [`${SCOPE}transport-relay`]: {
    dir: 'packages/transport-relay',
    layer: 2,
    uses: [`${SCOPE}contracts`],
    npm: [
      '@localix-ai/localixd-sdk',
      // The link's algorithms in script, for a page that is given no WebCrypto (Figma's frame).
      '@noble/ciphers',
      '@noble/curves',
      '@noble/hashes',
    ],
  },
  // The lab's tokens and shared primitives (PLT-017): nothing of ours below it, React the host's.
  [`${SCOPE}ui-kit`]: {
    dir: 'packages/ui-kit',
    layer: 1,
    uses: [],
    npm: ['react', 'react-dom', '@types/react', '@types/react-dom', 'happy-dom'],
  },
  // The code editor and the difference, which Localix Code and other apps of the lab take alike:
  // it draws, so it stands over the pure layers, and under the ui, which imports it.
  [`${SCOPE}editor`]: {
    dir: 'packages/editor',
    layer: 2,
    uses: [`${SCOPE}patch`],
    npm: [
      '@codemirror/autocomplete',
      '@codemirror/commands',
      '@codemirror/lang-cpp',
      '@codemirror/lang-css',
      '@codemirror/lang-go',
      '@codemirror/lang-html',
      '@codemirror/lang-java',
      '@codemirror/lang-javascript',
      '@codemirror/lang-json',
      '@codemirror/lang-markdown',
      '@codemirror/lang-php',
      '@codemirror/lang-python',
      '@codemirror/lang-rust',
      '@codemirror/lang-sql',
      '@codemirror/lang-xml',
      '@codemirror/lang-yaml',
      '@codemirror/language',
      '@codemirror/legacy-modes',
      '@codemirror/search',
      '@codemirror/state',
      '@codemirror/view',
      '@lezer/highlight',
      // The highlighter of code that is read (a difference, a word's type) and the glyphs' font.
      '@localix-ai/flowdown',
      '@vscode/codicons',
      'react',
      'react-dom',
      '@types/react',
      '@types/react-dom',
      'happy-dom',
    ],
  },
  [`${SCOPE}ui`]: {
    dir: 'packages/ui',
    layer: 2.2,
    uses: [`${SCOPE}contracts`, `${SCOPE}view`, `${SCOPE}ui-kit`, `${SCOPE}editor`],
    npm: [
      'react',
      'react-dom',
      'motion',
      '@localix-ai/flowdown',
      '@vscode/codicons',
      // The pages' shared kit (src/kit): class names joined with later utilities winning, and the
      // file and folder glyphs a tree draws when the host gives no icon theme (src/files).
      'clsx',
      'tailwind-merge',
      '@iconify-icons/vscode-icons',
      '@iconify/types',
      // Tailwind's theme and utilities and the animations its data-state variants use, the base a
      // page builds the ui's utility classes with (src/styles/tailwind).
      'tailwindcss',
      'tw-animate-css',
      // The bottom sheet under a finger: its drag, its stops and its release (controls/drawer.tsx),
      // and the dialog it is built on, taken at the drag's own version so the two share one.
      'vaul',
      // The QR code of the address a phone opens (machines/address-code.tsx): the matrix alone,
      // drawn in the ui's own ink; no dependency of its own.
      'uqr',
      '@radix-ui/react-dialog',
      // The composer's field: words with what is attached standing among them (TERM-191).
      '@codemirror/commands',
      '@codemirror/state',
      '@codemirror/view',
      '@types/react',
      '@types/react-dom',
      // A DOM for the tests that draw and redraw (tests/ only).
      'happy-dom',
    ],
  },
  // A browser's hands with no platform (the probe, interact, the window tool's actions over a
  // host's ports): Chrome's extension takes it, and the app's page for the Mac's own pages. Vite
  // builds the probe for both (`src/build`, the one build its hosts' configs use).
  [`${SCOPE}hands`]: {
    dir: 'packages/hands',
    layer: 2.5,
    uses: [`${SCOPE}program`, `${SCOPE}runtime`],
    npm: ['vite'],
  },
  // localixd on this computer for a host with Node beside it (the editor's extension, the notes
  // app's plugin): its process, its install and its updates; what they say goes through a port.
  [`${SCOPE}local-daemon`]: {
    dir: 'packages/local-daemon',
    layer: 2.5,
    uses: [`${SCOPE}contracts`, `${SCOPE}core`, `${SCOPE}runtime`],
    npm: ['@localix-ai/localixd-sdk'],
  },
  [`${SCOPE}fixtures`]: {
    dir: 'packages/fixtures',
    layer: 2.5,
    uses: [`${SCOPE}contracts`, `${SCOPE}view`, `${SCOPE}ui`],
    npm: [],
  },
  // The extension's manifest is its marketplace identity (`localix.localix-code`), so its name is
  // `localix-code`, unscoped.
  'localix-code': {
    dir: 'apps/vscode/extension',
    layer: 3,
    uses: [
      `${SCOPE}contracts`,
      `${SCOPE}view`,
      `${SCOPE}core`,
      `${SCOPE}runtime`,
      `${SCOPE}local-daemon`,
    ],
    npm: '*',
  },
  [`${SCOPE}obsidian`]: {
    dir: 'apps/obsidian',
    layer: 3,
    uses: [
      `${SCOPE}contracts`,
      `${SCOPE}view`,
      `${SCOPE}core`,
      `${SCOPE}runtime`,
      `${SCOPE}local-daemon`,
      `${SCOPE}ui`,
    ],
    npm: '*',
  },
  [`${SCOPE}figma`]: {
    dir: 'apps/figma',
    layer: 3,
    uses: [`${SCOPE}contracts`, `${SCOPE}runtime`, `${SCOPE}transport-relay`, `${SCOPE}ui`],
    npm: '*',
  },
  [`${SCOPE}vscode-page`]: {
    dir: 'apps/vscode/page',
    layer: 3,
    // Its dev page (`src/dev`) plays the fixtures; its shipped page does not (`.dependency-cruiser.cjs`).
    uses: [`${SCOPE}contracts`, `${SCOPE}ui`, `${SCOPE}fixtures`],
    npm: '*',
  },
  // The stand the shared ui is proven on (TERM-119): the fixtures drawn, for development and the
  // layout tests only, never shipped.
  [`${SCOPE}catalog`]: {
    dir: 'apps/catalog',
    layer: 3,
    uses: [`${SCOPE}ui`, `${SCOPE}editor`, `${SCOPE}fixtures`],
    npm: '*',
  },
  [`${SCOPE}embed`]: {
    dir: 'apps/embed',
    layer: 3,
    uses: [`${SCOPE}contracts`, `${SCOPE}runtime`, `${SCOPE}ui`],
    npm: '*',
  },
  [`${SCOPE}chrome`]: {
    dir: 'apps/chrome',
    layer: 3,
    uses: [`${SCOPE}contracts`, `${SCOPE}runtime`, `${SCOPE}ui`, `${SCOPE}hands`],
    npm: '*',
  },
  // The product's page (TERM-120): `app/` in a browser and in its Tauri shell (`src-tauri/`, the
  // Mac and Android), reaching the account's machines through the relay (TERM-118, PLT-016), the
  // runtime's page client on the relay's transport, one host per machine. Its screens are the
  // shared ui's; `preview/` is its dev page with test machines, which the product never imports.
  [`${SCOPE}web`]: {
    dir: 'apps/web',
    layer: 3,
    uses: [
      `${SCOPE}contracts`,
      `${SCOPE}runtime`,
      `${SCOPE}transport-relay`,
      `${SCOPE}ui`,
      `${SCOPE}view`,
      // The host composes the agent's hands with its platform's ports: the Mac's own pages
      // driven through the shell, the probe built once by the hands' own build.
      `${SCOPE}hands`,
    ],
    npm: [
      '@localix-ai/localixd-sdk',
      'react',
      'react-dom',
      'vite',
      '@vitejs/plugin-react',
      '@tailwindcss/vite',
      // The app around the page on a phone (TERM-120): its Tauri shell, its API and plugins.
      '@tauri-apps/api',
      '@tauri-apps/plugin-clipboard-manager',
      '@tauri-apps/plugin-haptics',
      '@tauri-apps/plugin-opener',
      '@tauri-apps/plugin-deep-link',
      '@tauri-apps/cli',
      // The page's errors to Sentry, where its build names a project (`src/host/page-errors.ts`).
      '@sentry/react',
      // The page's end-to-end tests (`tests/e2e`, `playwright.config.ts`).
      '@playwright/test',
      // A DOM for the shell's page scripts run as a page's web view runs them (tests/ only).
      'happy-dom',
    ],
  },
}
