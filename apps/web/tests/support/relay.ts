/**
 * The relay's checks on a page: packages/transport-relay's test entry
 * (`tests/support/browser-entry.ts`) and the web's host (`web-entry.ts` beside this file), each
 * bundled once by `bun build` for the browser (by path, so the package's tests stay its own) and
 * put on the test page (`test-page.ts`), a secure context with IndexedDB and WebCrypto.
 */
import type { Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

import { follow } from './page-told.ts'
import { TEST_PAGE } from './test-page.ts'

/** The page entries a test may put on: transport-relay's checks, and the web's host. */
const ENTRIES = {
  relay: resolve(
    import.meta.dirname,
    '../../../../packages/transport-relay/tests/support/browser-entry.ts',
  ),
  web: resolve(import.meta.dirname, 'web-entry.ts'),
} as const

/** The timings (`bench:relay`) take the entries as a product ships them: minified, for production. */
const PRODUCTION = process.env['LOCALIX_BENCH'] === '1' ? ['--production'] : []

const bundles = new Map<keyof typeof ENTRIES, string>()

const bundleOf = (entry: keyof typeof ENTRIES): string => {
  const made =
    bundles.get(entry) ??
    execFileSync(
      'bun',
      ['build', ENTRIES[entry], '--target', 'browser', '--format', 'iife', ...PRODUCTION],
      {
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024,
      },
    )
  bundles.set(entry, made)
  return made
}

/** `page` at the test page with the entries' functions on it (transport-relay's by default), what it
 *  says and asks kept from here on (`page-told.ts`). */
export async function withRelay(
  page: Page,
  entries: readonly (keyof typeof ENTRIES)[] = ['relay'],
): Promise<void> {
  follow(page)
  if (!page.url().startsWith(TEST_PAGE)) await page.goto(TEST_PAGE)
  for (const entry of entries) await page.addScriptTag({ content: bundleOf(entry) })
}
