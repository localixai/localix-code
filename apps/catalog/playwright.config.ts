/**
 * The layout tests of the shared ui (TERM-119): the catalogue served by Vite, opened in Chromium.
 * In CI the browser is Playwright's own pinned build, so the pictures compare across runs; on a
 * laptop it may be the installed Chrome (`LAYOUT_CHROME=1`), whose pictures are only looked at.
 * Pictures are taken with animations stopped and the clock fixed; a baseline is written only by
 * hand (`--update-snapshots`), never by CI. The page's own end-to-end tests are apps/web's.
 */
import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests',
  testMatch: '*.e2e.test.ts',
  fullyParallel: true,
  workers: 2,
  forbidOnly: true,
  retries: 0,
  updateSnapshots: process.env['CI'] ? 'none' : 'missing',
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5198',
    ...(process.env['LAYOUT_CHROME'] === '1' ? { channel: 'chrome' } : {}),
    colorScheme: 'dark',
    reducedMotion: 'reduce',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
  expect: { toHaveScreenshot: { animations: 'disabled', caret: 'hide', maxDiffPixels: 0 } },
  webServer: {
    // Its own server beside the catalogue a person keeps open (`bun run dev`, 5330), which the
    // dev server's lock on the project would otherwise refuse.
    command: 'bunx vite --bypass-lock',
    url: 'http://127.0.0.1:5198',
    timeout: 120_000,
    reuseExistingServer: !process.env['CI'],
  },
})
