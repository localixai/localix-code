/**
 * The page's build for the app around it on a phone (TERM-120, `src-tauri`): the Web's page with
 * no rig, as the phone's page was built, one script, one stylesheet and the fonts with fixed
 * names into `dist-app/`, which the shell serves from the app itself (`frontendDist`). No
 * hashing, no code splitting, no CDN: the WebView loads exactly these files.
 */
import tailwind from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'

import { probeBuild } from '@localix-code/hands/build'

const here = import.meta.dirname

export default defineConfig({
  root: here,
  publicDir: resolve(here, '../preview/public'),
  // The agents' hands' probe, by the hands' own build: its text the shell puts into the Mac's pages.
  plugins: [react(), tailwind(), probeBuild({ target: 'safari16' })],
  // Asset URLs relative to the page, as the app's own origin serves them.
  base: './',
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
    // Which Localix Account the page signs in to (`src/host/account-place.ts`): `local` the
    // platform run on this computer; none, id.localix.ai in a browser and no account in the
    // phone app, until the platform has the app's client.
    LOCALIX_ACCOUNT: JSON.stringify(process.env['LOCALIX_ACCOUNT'] ?? ''),
  },
  server: { port: 5314, strictPort: true, host: '127.0.0.1' },
  build: {
    outDir: resolve(here, '../dist-app'),
    emptyOutDir: true,
    // Android's system WebView updates with Chrome; 120 is the floor the pages build for.
    target: 'chrome120',
    cssCodeSplit: false,
    assetsInlineLimit: 0,
    sourcemap: false,
    modulePreload: false,
    // One script by design (no splitting, as above): its size is the chat's, not a mistake.
    chunkSizeWarningLimit: 4096,
    rollupOptions: {
      input: resolve(here, 'index.html'),
      output: {
        entryFileNames: 'index.js',
        assetFileNames: (asset) =>
          asset.names.some((name) => name.endsWith('.css')) ? 'index.css' : '[name][extname]',
        inlineDynamicImports: true,
      },
    },
  },
})
