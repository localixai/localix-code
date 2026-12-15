/**
 * The extension's build into `dist/`, the folder Chrome loads: the side panel (an HTML page with
 * its script and stylesheet), the service worker as
 * `background.js`, the icons from `public/`, `manifest.json` written from `src/manifest.ts`
 * with this package's version, and the hands' probe as `hands/probe.js`. No hashing and no CDN:
 * the manifest names exactly these files.
 */
import tailwind from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'
import { build, defineConfig } from 'vite'

import pkg from './package.json'
import { PROBE_FILE } from './src/hands/probe-link.ts'
import { manifestOf, PAGES, WORKER } from './src/manifest.ts'

const here = import.meta.dirname

/** Writes the manifest beside what the build made. */
const manifest = (): Plugin => ({
  name: 'localix-chrome-manifest',
  generateBundle() {
    this.emitFile({
      type: 'asset',
      fileName: 'manifest.json',
      source: `${JSON.stringify(manifestOf(pkg.version), null, 2)}\n`,
    })
  },
})

/** The page probe (`@localix-code/hands`' `probe/`), built from its source into one script for
 *  Chrome's tabs. Found by `require.resolve`: Vite rewrites `import.meta.resolve` in a config to a
 *  loader hook of its own, which a config loaded right after another build's sometimes lacked
 *  ("Cannot find package 'vite-module-runner:import-meta-resolve'"). */
const PROBE = createRequire(import.meta.url).resolve('@localix-code/hands/probe')

/** Builds the probe as one script that runs as it is injected (`src/hands/probe-link.ts`): a
 *  window nobody sees is never one here, and a script's run is held to 20 seconds. */
const probe = (): Plugin => ({
  name: 'localix-chrome-probe',
  async generateBundle() {
    const built = await build({
      configFile: false,
      logLevel: 'warn',
      define: { __HEADLESS__: 'false', __SCRIPT_MS__: '20000' },
      build: {
        write: false,
        target: 'chrome123',
        minify: true,
        lib: { entry: PROBE, formats: ['iife'], name: 'localixProbe', fileName: () => 'probe.js' },
      },
    })
    const [output] = Array.isArray(built) ? built : [built]
    const chunk = output && 'output' in output ? output.output[0] : undefined
    if (chunk?.type !== 'chunk') throw new Error('the probe built nothing')
    this.emitFile({ type: 'asset', fileName: PROBE_FILE, source: chunk.code })
  },
})

export default defineConfig({
  plugins: [react(), tailwind(), manifest(), probe()],
  base: './',
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    outDir: resolve(here, 'dist'),
    emptyOutDir: true,
    // The least Chrome the manifest names (`src/manifest.ts`): from 123 `light-dark()` is native,
    // so the theme is never polyfilled into variables that a later sheet's `color-scheme` pins.
    target: 'chrome123',
    assetsInlineLimit: 0,
    sourcemap: false,
    modulePreload: false,
    chunkSizeWarningLimit: 2048,
    rollupOptions: {
      input: {
        panel: resolve(here, PAGES.panel),
        background: resolve(here, 'src/background.ts'),
      },
      output: {
        entryFileNames: (chunk) => (chunk.name === 'background' ? WORKER : 'assets/[name].js'),
        chunkFileNames: 'assets/[name].js',
        assetFileNames: 'assets/[name][extname]',
      },
    },
  },
})
