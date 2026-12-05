/**
 * The phone page's build, as the editor's page is built: one script, one stylesheet and the
 * codicon font with fixed names, into `dist/` (`index.html`, `index.js`, `index.css`), which the
 * Tauri shell serves from the app itself (`src-tauri/tauri.conf.json`, `frontendDist`). No
 * hashing, no code splitting, no CDN: the WebView loads exactly these files.
 */
import tailwind from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'

const here = import.meta.dirname

export default defineConfig({
  plugins: [react(), tailwind()],
  // Asset URLs relative to the page, as the app's own origin serves them.
  base: './',
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    outDir: resolve(here, 'dist'),
    emptyOutDir: true,
    // Android's system WebView updates with Chrome; 120 is the floor the editor's page builds for.
    target: 'chrome120',
    cssCodeSplit: false,
    assetsInlineLimit: 0,
    sourcemap: false,
    modulePreload: false,
    // One script by design (no splitting, as above): its size is the chat's, not a mistake.
    chunkSizeWarningLimit: 2048,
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
