/**
 * The layout tests of the shared ui (TERM-119): the catalogue served by Vite, opened in Chromium.
 * In CI the browser is Playwright's own pinned build, so the pictures compare across runs; on a
 * laptop it may be the installed Chrome (`LAYOUT_CHROME=1`), whose pictures are only looked at.
 * Pictures are taken with animations stopped and the clock fixed; a baseline is written only by
 * hand (`--update-snapshots`), never by CI. The page's own end-to-end tests are apps/web's.
 */
import { defineConfig } from '@playwright/test'

import { treePort } from '../../scripts/tree-port.ts'

const PORT = treePort('catalog')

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
    baseURL: `http://127.0.0.1:${PORT}`,
    ...(process.env['LAYOUT_CHROME'] === '1' ? { channel: 'chrome' } : {}),
    colorScheme: 'dark',
    reducedMotion: 'reduce',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
  expect: { toHaveScreenshot: { animations: 'disabled', caret: 'hide', maxDiffPixels: 0 } },
  webServer: {
    // The catalogue built and served as files, beside the one a person keeps open (`bun run dev`,
    // 5330): a dev server shares the project's dependency cache with every other one, and when one
    // optimizes it again the others restart, so a frame opened then was never drawn (TERM-139).
    // Built, there is no optimizer and no socket to lose; the build takes about a second.
    command: `bunx vite build && bunx vite preview --port ${PORT} --strictPort --host 127.0.0.1`,
    url: `http://127.0.0.1:${PORT}`,
    timeout: 120_000,
    reuseExistingServer: !process.env['CI'],
  },
})
