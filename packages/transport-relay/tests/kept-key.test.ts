/**
 * An X25519 key as the page keeps it (`browser/kept-key.ts`): never the engine's own handle,
 * which one engine stores and reads back as nothing (a Mac's and an iPhone's web view: a device
 * there could never join its account), but its private half wrapped under a handle every engine
 * keeps. No private byte is kept in the clear, the key taken back agrees as the first did, and in
 * memory the private half is always a handle that cannot be read out.
 */
import { expect, test } from 'bun:test'

import { freshAgreement, keptOf, takenAgreement } from '../src/browser/kept-key.ts'
import { handleOf, webCrypto } from '../src/browser/webcrypto.ts'

test('a key taken back from its kept form agrees as the key first made did', async () => {
  const { key, kept } = await freshAgreement()
  const peer = await webCrypto.agreementKey()
  const first = await webCrypto.agree(key, peer.public)
  const again = await takenAgreement(kept)
  expect(again.public).toEqual(key.public)
  expect(await webCrypto.agree(again, peer.public)).toEqual(first)
  // The other side comes to the same secret from the public half alone.
  expect(await webCrypto.agree(peer, key.public)).toEqual(first)
})

test('the kept form holds no X25519 handle and no private byte in the clear', async () => {
  const { key, kept } = await freshAgreement()
  expect(Object.keys(kept).toSorted()).toEqual(['iv', 'public', 'under', 'wrapped'])
  expect(kept.under.algorithm.name).toBe('AES-GCM')
  expect(kept.under.extractable).toBe(false)
  // The wrapped PKCS #8 with its tag: longer than a bare key, and not the public half.
  expect(kept.wrapped.length).toBeGreaterThan(48)
  expect(Buffer.from(kept.wrapped).includes(Buffer.from(key.public))).toBe(false)
})

test('the handle in memory cannot be read out, whichever way the key came', async () => {
  const { key, kept } = await freshAgreement()
  expect(handleOf(key.private).extractable).toBe(false)
  expect(handleOf((await takenAgreement(kept)).private).extractable).toBe(false)
  expect(handleOf((await webCrypto.agreementKey()).private).extractable).toBe(false)
})

test('every key the page makes can be kept: its kept form is known by its handle', async () => {
  const made = await webCrypto.agreementKey()
  const kept = keptOf(made)
  expect(kept.public).toEqual(made.public)
  // A key taken back is known too, so what was read can be written again.
  expect(keptOf(await takenAgreement(kept))).toBe(kept)
})

test('a key the page did not make has no kept form, and saying so is an error', async () => {
  const pair = await crypto.subtle.generateKey({ name: 'X25519' }, false, ['deriveBits'])
  const foreign = { private: pair.privateKey, public: new Uint8Array(32) }
  expect(() => keptOf(foreign)).toThrow('not made here')
})
