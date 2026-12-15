/** The daemon's trust vectors, byte for byte, under Bun's WebCrypto. */
import { expect, test } from 'bun:test'

import { webCrypto } from '../src/browser/webcrypto.ts'
import { runTrustVectors } from './support/trust-vectors.ts'

test('both chains and the short code are the recorded ones', async () => {
  expect(await runTrustVectors(webCrypto)).toEqual({ entries: [], sas: [] })
})
