/**
 * Entry point of the import check (`bun run check:layers`): the layer rules generated from
 * `config/layers.cjs` (LS-ARCH-2, LS-CORE-1) and no cycle (LS-ARCH-3).
 */
const layers = require('./config/dependency-cruiser/layers.cjs')

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    ...layers,
    {
      name: 'LS-ARCH-3-no-cycle',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
    {
      // TERM-119: the fixtures are for development and tests only. A shipped page, a host or a
      // shared package never takes them; a dev page, the catalogue and the tests may.
      name: 'TERM-119-fixtures-not-in-product',
      severity: 'error',
      from: { pathNot: ['^packages/fixtures/', '/src/dev/', '/tests/', '^apps/catalog/'] },
      to: { path: '^packages/fixtures/' },
    },
    {
      // TERM-120: the page's technical preview (`apps/web/preview`) is for development alone. The
      // shipped page (`app/`) and its host (`src/`) never take from it; it takes from them.
      name: 'TERM-120-preview-not-in-product',
      severity: 'error',
      from: { path: '^apps/web/(app|src)/' },
      to: { path: '^apps/web/preview/' },
    },
    {
      // TERM-118: inside the relay transport, the platform is `browser/`'s alone and each part
      // reaches only those below it: protocol ← crypto's port ← noise ← core ← transport.
      name: 'TERM-118-relay-pure-parts',
      severity: 'error',
      from: { path: '^packages/transport-relay/src/(protocol|crypto|noise|trust|core)/' },
      to: { path: '^packages/transport-relay/src/(browser|transport)/' },
    },
    {
      name: 'TERM-118-relay-protocol-below-all',
      severity: 'error',
      from: { path: '^packages/transport-relay/src/(protocol|crypto)/' },
      to: { path: '^packages/transport-relay/src/(noise|trust|core)/' },
    },
    {
      // noise and trust are side by side under core: the channel and the log know nothing of
      // each other, and neither knows the core that joins them.
      name: 'TERM-118-relay-noise-below-core',
      severity: 'error',
      from: { path: '^packages/transport-relay/src/noise/' },
      to: { path: '^packages/transport-relay/src/(core|trust)/' },
    },
    {
      name: 'TERM-118-relay-trust-below-core',
      severity: 'error',
      from: { path: '^packages/transport-relay/src/trust/' },
      to: { path: '^packages/transport-relay/src/(core|noise)/' },
    },
    {
      name: 'not-to-unresolvable',
      severity: 'error',
      from: {},
      // `vscode` is the editor's own module, given to the extension at run time (types only here);
      // the hands' probe is a module of the page's own build (`probeBuild`, `virtual:`), as the
      // built page is of the notes app's plugin (`apps/obsidian/scripts/build.ts`), whose app
      // gives it `obsidian`, `electron` and the notes' editor.
      to: {
        couldNotResolve: true,
        pathNot: ['^vscode$', '^electron$', '^obsidian$', '^virtual:localix-'],
      },
    },
  ],
  options: {
    // TypeScript 7 has no JavaScript compiler API; swc parses the sources instead.
    parser: 'swc',
    doNotFollow: { path: 'node_modules' },
    exclude: { path: ['node_modules', '[.]d[.]ts$', '(^|/)dist/'] },
    tsConfig: { fileName: 'tsconfig.json' },
    combinedDependencies: true,
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
      extensions: ['.ts', '.js', '.cjs', '.json'],
    },
  },
}
