/**
 * The plugin as Obsidian loads it, into `dist/`: `main.js` (the plugin with the built page inside
 * it as text), `manifest.json` and `styles.css`. Run after the page's own build (`vite build`).
 * The manifest is at the repository's root, where Obsidian's community catalogue reads it.
 *
 *   bun run build        (in apps/obsidian)
 */
import { build } from 'esbuild'
import { cpSync, mkdirSync, readFileSync } from 'node:fs'
import { builtinModules } from 'node:module'
import { join } from 'node:path'

import manifest from '../../../manifest.json'
import pkg from '../package.json'

const root = join(import.meta.dir, '..')
const dist = join(root, 'dist')
/** The lab's mark, the ui's one drawing of it. */
const MARK = join(root, '../../packages/ui/src/styles/localix-mark.svg')
const page = (file: string): string => readFileSync(join(root, 'build/page', file), 'utf8')

if (manifest.version !== pkg.version) {
  throw new Error(`manifest.json says ${manifest.version}, package.json ${pkg.version}`)
}
mkdirSync(dist, { recursive: true })
await build({
  entryPoints: [join(root, 'src/plugin/main.ts')],
  outfile: join(dist, 'main.js'),
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: 'chrome120',
  minify: true,
  // What Obsidian gives a plugin at run time, and Node's own modules.
  external: [
    'obsidian',
    'electron',
    '@codemirror/view',
    '@codemirror/state',
    ...builtinModules,
    ...builtinModules.map((name) => `node:${name}`),
  ],
  plugins: [
    {
      name: 'localix-page',
      setup(plugin) {
        plugin.onResolve({ filter: /^virtual:localix-page$/ }, ({ path }) => ({
          path,
          namespace: 'page',
        }))
        plugin.onLoad({ filter: /.*/, namespace: 'page' }, () => ({
          contents: [
            `export const script = ${JSON.stringify(page('index.js'))}`,
            `export const style = ${JSON.stringify(page('index.css'))}`,
            `export const mark = ${JSON.stringify(readFileSync(MARK, 'utf8'))}`,
          ].join('\n'),
        }))
      },
    },
  ],
})
cpSync(join(root, '../../manifest.json'), join(dist, 'manifest.json'))
cpSync(join(root, 'styles.css'), join(dist, 'styles.css'))
