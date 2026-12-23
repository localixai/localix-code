/**
 * The extension's build into `dist/`, the folder Chrome loads: the side panel (an HTML page with
 * its script and stylesheet), the service worker as
 * `background.js`, the icons from `public/`, `manifest.json` written from `src/manifest.ts`
 * with this package's version, and the hands' probe as `hands/probe.js`. No hashing and no CDN:
 * the manifest names exactly these files.
 */
import tailwind from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'
import { defineConfig } from 'vite'

import { probeBuild } from '@localix-code/hands/build'

import pkg from './package.json'
import { PROBE_FILE } from './src/hands/probe-file.ts'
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

export default defineConfig({
  // The hands' probe, by the hands' own build: one script Chrome puts into a tab (probe-link.ts).
  plugins: [react(), tailwind(), manifest(), probeBuild({ target: 'chrome123', file: PROBE_FILE })],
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
