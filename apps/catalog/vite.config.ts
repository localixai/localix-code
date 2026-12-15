/**
 * The catalogue's page (TERM-119): the shared ui drawn from `@localix-code/fixtures`, on its own
 * tokens, for development and the layout tests. Never shipped.
 */
import tailwind from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'

export default defineConfig({
  root: resolve(import.meta.dirname, 'src'),
  plugins: [react(), tailwind()],
  server: { port: 5198, strictPort: true, host: '127.0.0.1' },
  build: { outDir: resolve(import.meta.dirname, 'dist'), emptyOutDir: true },
})
