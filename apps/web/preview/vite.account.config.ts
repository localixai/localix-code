/**
 * The page's account preview (dev only, never shipped): the page signed in to a Localix
 * account, with no rig. `bun run preview:account` in `apps/web`, then http://127.0.0.1:5312
 * (`src/account.tsx`): the platform run on this computer (localix-platform `scripts/local up`)
 * signs it in as `localix-web`, and it reaches the account's machines through that platform's
 * relay, or on this computer's own port. A server of its own, beside the rig's (`vite.config.ts`).
 */
import tailwind from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'

import { probeBuild } from '@localix-code/hands/build'

import type { Plugin } from 'vite'

/** The account page is the one at `/`, so the bare address (the redirect URI) opens it. */
const accountRoot: Plugin = {
  name: 'localix-preview-account-root',
  configureServer(server) {
    server.middlewares.use((request, _response, next) => {
      const url = request.url ?? ''
      if (url === '/' || url.startsWith('/?')) request.url = `/account.html${url.slice(1)}`
      next()
    })
  },
}

// Vite takes a config as the module's default export.
// oxlint-disable-next-line import/no-default-export
export default defineConfig({
  root: resolve(import.meta.dirname, 'src'),
  cacheDir: resolve(import.meta.dirname, '../node_modules/.vite-preview-account'),
  publicDir: resolve(import.meta.dirname, 'public'),
  // The same page as the app's: the hands' probe it hands the Mac's shell (none here).
  plugins: [react(), tailwind(), accountRoot, probeBuild({ target: 'safari16' })],
  server: { port: 5312, strictPort: true, host: '127.0.0.1' },
})
