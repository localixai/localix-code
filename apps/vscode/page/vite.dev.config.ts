/**
 * The dev page: `src/dev/index.html` served with a fake host that plays scripted stories, on the
 * editor's Dark Modern theme variables, so the ui can be seen and worked on in a browser.
 */
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'

export default defineConfig({
  root: resolve(import.meta.dirname, 'src/dev'),
  plugins: [react(), tailwindcss()],
  server: { port: 5199, strictPort: true, host: '127.0.0.1' },
})
