/**
 * The daemon's interop vectors, byte for byte, under Bun's WebCrypto: identities and
 * fingerprints, the refusal of a key of low order, pairing codes and their keys, the relay
 * proof, sealed frames with a rekey every three, and every plaintext a peer could send.
 */
import { expect, test } from 'bun:test'

import { webCrypto } from '../src/browser/webcrypto.ts'
import { runVectors } from './support/vectors.ts'

test('every group of the interop vectors holds', async () => {
  const { results, facts } = await runVectors(webCrypto)
  expect(facts.deterministicEd25519).toBe(true)
  expect(Object.keys(results)).toEqual([
    'identities',
    'low_order',
    'codes',
    'proof',
    'rekey',
    'decode',
  ])
  expect(results).toEqual(Object.fromEntries(Object.keys(results).map((name) => [name, []])))
})
