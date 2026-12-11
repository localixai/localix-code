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
 *   1 core        the client: the daemon's decoded messages and intents in,      contracts,
 *                 state, view ops and effects out; sans I/O (LS-CORE-1)          view, patch
 *   2 runtime     a host's loop around the core, the effect table over its     contracts, core
 *                 ports, the connection to localixd on any transport
 *   2 ui          React components that draw the view model and emit intents   contracts, view
 *   3 extension   apps/vscode/extension: the VS Code host (process, editors,   everything below
 *                 webviews); the composition
 *   3 vscode-page apps/vscode/page: the page inside a webview, the bridge to    contracts, view, ui
 *                 the host and the ui
 *   3 mobile      apps/mobile: the phone's page, the core's whole host in a     contracts,
 *                 WebView (localixd over its loopback WebSocket) and the ui     runtime, ui
 *   3 chrome      apps/chrome: the browser's extension, the chat in a side      contracts,
 *                 panel beside a tab (the same page client as the phone's)      runtime, ui
 *   3 web         apps/web: Localix Code in a browser, the workspace over a     contracts,
 *                 daemon's loopback port (the same page client)                 runtime, ui
 *
 * The wire is `@localix-ai/localixd-sdk`'s: its types, decoders and `readMeta` (no I/O) in the core,
 * its `connect` and JSON-RPC peer in the runtime, on the transport each host opens. The ui never
 * sees the wire: it draws `contracts`' view model and speaks `contracts`' bridge.
 */
const SCOPE = '@localix-code/'

module.exports = {
  [`${SCOPE}contracts`]: { dir: 'packages/contracts', layer: 0, uses: [], npm: [] },
  [`${SCOPE}patch`]: { dir: 'packages/patch', layer: 1, uses: [], npm: [] },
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
  [`${SCOPE}ui`]: {
    dir: 'packages/ui',
    layer: 2,
    uses: [`${SCOPE}contracts`, `${SCOPE}view`],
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
      '@types/react',
      '@types/react-dom',
      // A DOM for the tests that draw and redraw (tests/ only).
      'happy-dom',
    ],
  },
  // The extension's manifest is its marketplace identity (`localix.code`), so its name is `code`,
  // unscoped.
  code: {
    dir: 'apps/vscode/extension',
    layer: 3,
    uses: [`${SCOPE}contracts`, `${SCOPE}view`, `${SCOPE}patch`, `${SCOPE}core`, `${SCOPE}runtime`],
    npm: '*',
  },
  [`${SCOPE}vscode-page`]: {
    dir: 'apps/vscode/page',
    layer: 3,
    uses: [`${SCOPE}contracts`, `${SCOPE}view`, `${SCOPE}ui`],
    npm: '*',
  },
  [`${SCOPE}mobile`]: {
    dir: 'apps/mobile',
    layer: 3,
    uses: [`${SCOPE}contracts`, `${SCOPE}runtime`, `${SCOPE}ui`],
    npm: '*',
  },
  [`${SCOPE}chrome`]: {
    dir: 'apps/chrome',
    layer: 3,
    uses: [`${SCOPE}contracts`, `${SCOPE}runtime`, `${SCOPE}ui`],
    npm: '*',
  },
  [`${SCOPE}web`]: {
    dir: 'apps/web',
    layer: 3,
    uses: [`${SCOPE}contracts`, `${SCOPE}runtime`, `${SCOPE}ui`],
    npm: '*',
  },
}
