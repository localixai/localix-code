/**
 * The page probe (`probe/`) built from its source into one script that runs as it is put into a
 * page, by the one build every host uses: a Vite plugin that gives the script as a file of the
 * host's build (Chrome's extension, `hands/probe.js`, put into a tab's isolated world), or as a
 * module whose default export is its text (`PROBE_MODULE`: the app's page, which hands it to the
 * shell to put into a page's content world). Built once per build, never copied. It is built as
 * for a page someone may be looking at (`__HEADLESS__` false): the person's own keys and typing
 * reach the page, even in a Mac page out of sight, whose window is still the person's. A script's
 * run is held to 20 seconds.
 */
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import { build } from 'vite'

/** The module the probe's text is imported from. */
export const PROBE_MODULE = 'virtual:localix-hands-probe'
const RESOLVED = `\0${PROBE_MODULE}`

/** The probe's entry, beside this build. */
const ENTRY = fileURLToPath(new URL('../probe/probe.ts', import.meta.url))

/** The probe as one script for engines from `target` on (Vite's build target). */
async function built(target: string): Promise<string> {
  const output = await build({
    configFile: false,
    logLevel: 'warn',
    define: { __HEADLESS__: 'false', __SCRIPT_MS__: '20000' },
    build: {
      write: false,
      target,
      minify: true,
      lib: { entry: ENTRY, formats: ['iife'], name: 'localixProbe', fileName: () => 'probe.js' },
    },
  })
  const [first] = Array.isArray(output) ? output : [output]
  const chunk = first && 'output' in first ? first.output[0] : undefined
  // A chunk has its code; an asset (no script) has none.
  if (chunk === undefined || !('code' in chunk)) throw new Error('the probe built nothing')
  return chunk.code
}

/** The plugin: the probe for `target`, as the file `file` of the build when one is named, and as
 *  `PROBE_MODULE` to whatever imports it. */
export function probeBuild(options: { readonly target: string; readonly file?: string }): Plugin {
  let source: Promise<string> | null = null
  const probe = () => (source ??= built(options.target))
  return {
    name: 'localix-hands-probe',
    resolveId: (id) => (id === PROBE_MODULE ? RESOLVED : null),
    load: async (id) =>
      id === RESOLVED ? `export default ${JSON.stringify(await probe())}` : null,
    async generateBundle() {
      if (options.file === undefined) return
      this.emitFile({ type: 'asset', fileName: options.file, source: await probe() })
    },
  }
}
