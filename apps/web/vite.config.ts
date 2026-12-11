/**
 * The web client's build: one page into `dist/`, served by anything that serves files. The dev
 * server listens on 5180, the origin a local localixd lets in (`[listen] allowed_origins`).
 */
import tailwind from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'

const here = import.meta.dirname

export default defineConfig({
  plugins: [react(), tailwind()],
  base: './',
  server: { port: 5180, strictPort: true },
  build: {
    outDir: resolve(here, 'dist'),
    emptyOutDir: true,
    target: 'chrome120',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 4096,
  },
})
