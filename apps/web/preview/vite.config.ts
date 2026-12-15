/**
 * The page's technical preview (TERM-118, dev only, never shipped): the web's real host
 * (`src/host`) on the shared ui, at a real localixd behind the test relay (`rig-plugin.ts`).
 * `bun run preview` in `apps/web`, then http://127.0.0.1:5310. The page signed in to a Localix
 * account is the account preview's (`vite.account.config.ts`).
 */
import tailwind from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'

import { probeBuild } from '@localix-code/hands/build'

import { rigPlugin } from './rig-plugin.ts'

const PORT = process.env['LOCALIX_PREVIEW'] === '1' ? 5311 : 5310

// Vite takes a config as the module's default export.
// oxlint-disable-next-line import/no-default-export
export default defineConfig({
  root: resolve(import.meta.dirname, 'src'),
  // Each mode its own cache, so the two can run side by side (Vite holds one server a cache).
  ...(PORT === 5310
    ? {}
    : { cacheDir: resolve(import.meta.dirname, '../node_modules/.vite-preview-tests') }),
  publicDir: resolve(import.meta.dirname, 'public'),
  plugins: [
    react(),
    tailwind(),
    rigPlugin(`http://127.0.0.1:${PORT}`),
    // The same page as the app's: the hands' probe it hands the Mac's shell (none here).
    probeBuild({ target: 'safari16' }),
  ],
  server: { port: PORT, strictPort: true, host: '127.0.0.1' },
})
