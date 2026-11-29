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
      name: 'not-to-unresolvable',
      severity: 'error',
      from: {},
      // `vscode` is the editor's own module, given to the extension at run time (types only here).
      to: { couldNotResolve: true, pathNot: '^vscode$' },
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
