/**
 * The link's cryptography in each browser engine (packages/transport-relay, TERM-118): the
 * daemon's interop, trust and Noise vectors, the same runners Bun runs (`tests/support/vectors.ts`,
 * `trust-vectors.ts`), bundled and run
 * on the test page (`support/test-page.ts`), a secure context. Every group must hold byte for byte in
 * Chromium, Firefox and WebKit (Playwright's WebKit is not Safari).
 */
import { expect, test } from '@playwright/test'

import { withRelay } from '../support/relay.ts'

test('the interop vectors hold in this engine', async ({ page, browserName }) => {
  await withRelay(page)
  type Run = { results: Record<string, string[]>; facts: { deterministicEd25519?: boolean } }
  const { results, facts } = await page.evaluate(() =>
    (globalThis as unknown as { relayVectors: () => Promise<Run> }).relayVectors(),
  )
  const said = `${browserName}: Ed25519 ${facts.deterministicEd25519 ? 'deterministic' : 'randomized, verifies'}`
  test.info().annotations.push({ type: 'engine', description: said })
  expect(Object.keys(results)).toEqual([
    'identities',
    'low_order',
    'codes',
    'proof',
    'rekey',
    'decode',
    'entries',
    'sas',
    'ik',
    'noise',
    'rust_frames',
  ])
  expect(results).toEqual(Object.fromEntries(Object.keys(results).map((name) => [name, []])))
})
