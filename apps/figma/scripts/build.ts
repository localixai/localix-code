/**
 * The plugin as Figma loads it, into `dist/`: `manifest.json`, `code.js` (the half at the file) and
 * `ui.html` (the built page, whole in one document). Run after the page's own build (`vite build`).
 * `LOCALIXD_PORT` builds one for a localixd on another port, the manifest's allowed address too, into
 * `build/port-<port>/`: `dist/` is what Figma has open, and it follows that folder as it changes.
 *
 *   bun run build        (in apps/figma)
 */
import { build } from 'esbuild'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import manifest from '../manifest.json'

const root = join(import.meta.dir, '..')
const page = (file: string): string => readFileSync(join(root, 'build/page', file), 'utf8')

const allowed = manifest.networkAccess.allowedDomains.join(' ')
const own = /^ws:\/\/localhost:(\d+)$/.exec(allowed)?.[1]
if (own === undefined) throw new Error(`the manifest allows ${allowed}, not one port of localhost`)
const port = process.env['LOCALIXD_PORT'] ?? own
const dist = join(root, port === own ? 'dist' : `build/port-${port}`)

/** Text an element of the document holds as it is: its own closing tag would end it early. */
const inside = (text: string, tag: 'script' | 'style'): string =>
  text.replaceAll(new RegExp(`</(${tag})`, 'gi'), '<\\/$1').replaceAll('<!--', '<\\!--')

const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Localix Code</title>
    <style>${inside(page('index.css'), 'style')}</style>
  </head>
  <body>
    <div id="root"></div>
    <script>${inside(page('index.js'), 'script')}</script>
  </body>
</html>
`

mkdirSync(dist, { recursive: true })
await build({
  entryPoints: [join(root, 'src/plugin/main.ts')],
  outfile: join(dist, 'code.js'),
  bundle: true,
  format: 'iife',
  // Figma's own engine for this half reads no newer syntax.
  target: 'es2017',
  define: { LOCALIXD_PORT: port },
})
writeFileSync(join(dist, 'ui.html'), html)
const networkAccess = { ...manifest.networkAccess, allowedDomains: [`ws://localhost:${port}`] }
writeFileSync(
  join(dist, 'manifest.json'),
  `${JSON.stringify({ ...manifest, networkAccess }, null, 2)}\n`,
)
