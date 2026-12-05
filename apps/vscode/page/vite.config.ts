/**
 * The page's build: one script, one stylesheet and the codicon font with fixed names, into the
 * extension's `dist/webview/` (`index.js`, `index.css`, `codicon.ttf`). No hashing, no code
 * splitting, no CDN: the webview loads exactly these files under a strict content security policy
 * (the font through `font-src`, by a URL relative to the stylesheet).
 */
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'

const here = import.meta.dirname

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Asset URLs relative to the stylesheet, so the font resolves inside the webview's resource root.
  base: './',
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    outDir: resolve(here, '../extension/dist/webview'),
    emptyOutDir: true,
    target: 'chrome120',
    cssCodeSplit: false,
    assetsInlineLimit: 0,
    sourcemap: false,
    modulePreload: false,
    rollupOptions: {
      input: resolve(here, 'src/main.tsx'),
      // The dynamic-import helper names `import.meta`; with every import inlined it never runs.
      onwarn(warning, warn) {
        if (warning.code !== 'EMPTY_IMPORT_META') warn(warning)
      },
      output: {
        format: 'iife',
        entryFileNames: 'index.js',
        assetFileNames: (asset) =>
          asset.names.some((name) => name.endsWith('.css')) ? 'index.css' : '[name][extname]',
        inlineDynamicImports: true,
      },
    },
  },
})
