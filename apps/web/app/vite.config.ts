/**
 * The page's build for the app around it on a phone (TERM-120, `src-tauri`): the Web's page with
 * no rig, as the phone's page was built, one script, one stylesheet and the fonts with fixed
 * names into `dist-app/`, which the shell serves from the app itself (`frontendDist`). No
 * hashing, no code splitting, no CDN: the WebView loads exactly these files.
 */
import tailwind from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'
import { defineConfig, loadEnv } from 'vite'

import { probeBuild } from '@localix-code/hands/build'

import { stampedPage } from '../src/host/page-stamp.ts'

const here = import.meta.dirname

/** The page's release, the package's version: what Sentry files each error under. */
const RELEASE = (
  JSON.parse(readFileSync(resolve(here, '../package.json'), 'utf8')) as {
    version: string
  }
).version

/** The page's files a release must reach at once. */
const STAMPED = ['index.js', 'index.css']

/**
 * For the page served to browsers through a cache (the Web's image, `LOCALIX_PAGE_STAMP=1` in
 * server-release.yml): the built page asks for its script and stylesheet by their digests
 * (`page-stamp.ts`). The names stay fixed, so the shell's own page is built as ever.
 */
const pageStamp = (): Plugin => ({
  name: 'localix-page-stamp',
  apply: 'build',
  enforce: 'post',
  generateBundle(_options, bundle) {
    const page = bundle['index.html']
    if (page?.type !== 'asset') throw new Error('the build made no index.html to stamp')
    const digests: Record<string, string> = {}
    for (const name of STAMPED) {
      const file = bundle[name]
      if (file === undefined) throw new Error(`the build made no ${name} to stamp`)
      const bytes = file.type === 'chunk' ? file.code : file.source
      digests[name] = createHash('sha256').update(bytes).digest('hex').slice(0, 16)
    }
    page.source = stampedPage(String(page.source), digests)
  },
})

/**
 * The built page served by `vite preview` (the lab's local stand) says what the release's server
 * says of what the page may load and run: the Content-Security-Policy of `nginx.conf`, read from
 * that file so it has one owner, `$http_host` being the host asked; and that no film is the server's. A page the policy would break is
 * seen broken on the stand, before a release.
 */
const releasePolicy = (): Plugin => ({
  name: 'localix-release-policy',
  configurePreviewServer(server) {
    const nginx = readFileSync(resolve(here, '../nginx.conf'), 'utf8')
    const policy = /Content-Security-Policy "([^"]+)"/.exec(nginx)?.[1]
    if (policy === undefined) throw new Error('nginx.conf names no Content-Security-Policy')
    server.middlewares.use((request, response, next) => {
      const rawHost = request.headers.host ?? 'localhost'
      const host = /^[a-zA-Z0-9.-]+(?::\d+)?$/.test(rawHost) ? rawHost : 'localhost'
      response.setHeader('Content-Security-Policy', policy.replaceAll('$http_host', host))
      if (request.url?.startsWith('/film/') !== true) return next()
      response.statusCode = 404
      return response.end()
    })
  },
})

export default defineConfig(({ command, mode }) => ({
  root: here,
  publicDir: resolve(here, '../preview/public'),
  // The agents' hands' probe, by the hands' own build: its text the shell puts into the Mac's pages.
  plugins: [
    react(),
    tailwind(),
    probeBuild({ target: 'safari16' }),
    releasePolicy(),
    ...(process.env['LOCALIX_PAGE_STAMP'] === '1' ? [pageStamp()] : []),
  ],
  // Asset URLs relative to the page, as the app's own origin serves them.
  base: './',
  define: {
    ...(command === 'build' ? { 'process.env.NODE_ENV': JSON.stringify('production') } : {}),
    // Which Localix Account the page signs in to (`src/host/account-place.ts`): `local` the
    // platform run on this computer; none, id.localix.ai.
    LOCALIX_ACCOUNT: JSON.stringify(process.env['LOCALIX_ACCOUNT'] ?? ''),
    // The Sentry project the page sends its errors to (`src/host/page-errors.ts`), as the build
    // names it in `VITE_SENTRY_DSN` (`app/.env.production`, or the build's own environment); none,
    // nothing is sent. The release's policy lets the page reach that project's origin alone
    // (`nginx.conf`, held to it by `tests/page-errors.test.ts`).
    // A build for the platform run on this computer (`LOCALIX_ACCOUNT=local`: the stand, a twin's
    // walk) names none: a test person's failures are not the product's.
    LOCALIX_SENTRY_DSN: JSON.stringify(
      process.env['LOCALIX_ACCOUNT'] === 'local'
        ? ''
        : (loadEnv(mode, here, 'VITE_')['VITE_SENTRY_DSN'] ?? ''),
    ),
    LOCALIX_RELEASE: JSON.stringify(RELEASE),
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
}))
