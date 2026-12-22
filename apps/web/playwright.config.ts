/**
 * The page's end-to-end tests (`tests/e2e/`), each run by its own script in `package.json`:
 *
 *   test:link     the link's cryptography and store (packages/transport-relay) in Chromium,
 *                 Firefox and WebKit, on the test page (`tests/support/test-page.ts`)
 *   test:relay    `rig/`: the web's host at a real daemon behind the test relay (`localixd`'s
 *                 `web-rig`, built with cargo before the run), in every engine
 *   bench:relay   `bench/`: the relay's timings on the same rig, in Chromium
 *   test:app      `app/`: the app's own page (`app/`) in a browser with no machine to reach
 *   test:preview  `preview/`: the preview with its test machines, in every engine
 *   audit:web     `preview/audit`: the Web's design audit and its parity board
 *
 * In CI the browser is Playwright's own pinned build; on a laptop it may be the installed Chrome
 * (`LAYOUT_CHROME=1`).
 */
import { defineConfig } from '@playwright/test'

import { TEST_PAGE_PORT } from './tests/support/test-page.ts'

// The preview serves its own disposable rig. Keep it separate from an open developer preview.
const PREVIEW = process.env['LOCALIX_PREVIEW'] === '1'
const RUNNING = PREVIEW && process.env['LOCALIX_PREVIEW_RUNNING'] === '1'
/** `app/`, only by `bun run test:app`, which sets this. */
const APP = process.env['LOCALIX_APP'] === '1'
const PORT = APP ? 5314 : RUNNING ? 5310 : PREVIEW ? 5311 : TEST_PAGE_PORT

/** The link's tests, run in every engine. */
const RELAY = /(crypto|relay)-[\w-]+\.e2e\.test\.ts/

/** `rig/` runs a real daemon, built with cargo: only by `bun run test:relay`, which sets this,
 *  never in the link's run, whose image has no Rust. */
const RIG = process.env['LOCALIX_RIG'] === '1'

/** `bench/`, the relay's timings on the rig: only by `bun run bench:relay`, which sets this. */
const BENCH = process.env['LOCALIX_BENCH'] === '1'

/** `preview/audit`, the Web's design audit and parity board: only by `bun run audit:web`. */
const AUDIT = process.env['LOCALIX_AUDIT'] === '1'
const NO_AUDIT = AUDIT ? [] : ['**/preview/audit.e2e.test.ts']
/** What a run leaves out unless its script asks for it. A project's own `testIgnore` replaces the
 *  run's, so each project repeats all of it: without it Firefox and WebKit ran `rig/` and `bench/`
 *  in the link's run, which has no rig. */
const LEFT_OUT = [
  ...(PREVIEW ? [] : ['**/preview/**']),
  ...(APP ? [] : ['**/app/**']),
  ...(RIG ? [] : ['**/rig/**']),
  ...(BENCH ? [] : ['**/bench/**']),
  ...NO_AUDIT,
]

/** What serves the page under test: the app's build, the preview, or the empty test page. */
const SERVER = APP
  ? 'bunx vite --config app/vite.config.ts'
  : PREVIEW
    ? 'bun run preview --bypass-lock'
    : 'bun tests/support/test-page.ts'

export default defineConfig({
  testDir: APP ? 'tests/e2e/app' : PREVIEW ? 'tests/e2e/preview' : 'tests/e2e',
  testMatch: '*.e2e.test.ts',
  testIgnore: LEFT_OUT,
  ...(RIG ? { globalSetup: './tests/support/rig-setup.ts' } : {}),
  fullyParallel: true,
  workers: PREVIEW ? 1 : 2,
  forbidOnly: true,
  retries: 0,
  updateSnapshots: process.env['CI'] ? 'none' : 'missing',
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    ...(process.env['LAYOUT_CHROME'] === '1' ? { channel: 'chrome' } : {}),
    colorScheme: 'dark',
    reducedMotion: 'reduce',
    // No pictures of the test page, which is empty: WebKit takes each on the browser's own main
    // thread, for every page open, and with several open nothing else of it goes on.
    trace: PREVIEW ? 'off' : { mode: 'retain-on-failure', screenshots: APP },
  },
  // The link's cryptography and store in every engine, and the preview's pages; the link's load
  // cycles (`rig/load-cycles`) in Chromium alone, whose protocol reads the heap.
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    {
      name: 'firefox',
      use: { browserName: 'firefox' },
      testMatch: PREVIEW ? '*.e2e.test.ts' : RELAY,
      // Firefox stands in for no touch screen: the phone's pages run in Chromium and WebKit.
      testIgnore: [
        ...LEFT_OUT,
        '**/preview/phone.e2e.test.ts',
        '**/preview/phone-sheet*.e2e.test.ts',
        '**/preview/phone-hold.e2e.test.ts',
        '**/preview/phone-page-swipe.e2e.test.ts',
        '**/preview/phone-picture.e2e.test.ts',
        '**/preview/phone-page-file.e2e.test.ts',
      ],
    },
    {
      name: 'webkit',
      use: { browserName: 'webkit' },
      testMatch: PREVIEW ? '*.e2e.test.ts' : RELAY,
      // A sheet's drag follows a finger, which Chromium emulates; WebKit's desktop engine sends it
      // a mouse the drag does not take (the phone's own finger is checked on the device).
      testIgnore: [
        ...LEFT_OUT,
        '**/preview/phone-sheet-drag.e2e.test.ts',
        // A long press, a page's swipe and a pinch are sent through Chromium's own touch input (its
        // devtools protocol).
        '**/preview/phone-hold.e2e.test.ts',
        '**/preview/phone-page-swipe.e2e.test.ts',
        '**/preview/phone-picture.e2e.test.ts',
      ],
    },
  ],
  expect: { toHaveScreenshot: { animations: 'disabled', caret: 'hide', maxDiffPixels: 0 } },
  ...(RUNNING
    ? {}
    : {
        webServer: {
          command: SERVER,
          url: `http://127.0.0.1:${PORT}`,
          timeout: 120_000,
          reuseExistingServer: !PREVIEW && !process.env['CI'],
        },
      }),
})
