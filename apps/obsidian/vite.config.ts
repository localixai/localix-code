/**
 * The chat page's build: one script and one stylesheet, the fonts inside it, into `build/page/`.
 * A plugin of Obsidian is three files (`main.js`, `manifest.json`, `styles.css`), so
 * `scripts/build.ts` puts both into `main.js`, and nothing is loaded from anywhere else.
 */
import tailwind from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'

const here = import.meta.dirname

export default defineConfig({
  plugins: [react(), tailwind()],
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    outDir: resolve(here, 'build/page'),
    emptyOutDir: true,
    // The Electron of the oldest installer Obsidian still updates from.
    target: 'chrome120',
    cssCodeSplit: false,
    // Every asset goes into the stylesheet: there is no folder to load one from.
    assetsInlineLimit: () => true,
    sourcemap: false,
    modulePreload: false,
    chunkSizeWarningLimit: 16_384,
    rollupOptions: {
      input: resolve(here, 'src/page/main.tsx'),
      // The dynamic-import helper names `import.meta`; with every import inlined it never runs.
      onwarn(warning, warn) {
        if (warning.code !== 'EMPTY_IMPORT_META') warn(warning)
      },
      output: {
        format: 'iife',
        entryFileNames: 'index.js',
        assetFileNames: 'index[extname]',
        inlineDynamicImports: true,
      },
    },
  },
})
