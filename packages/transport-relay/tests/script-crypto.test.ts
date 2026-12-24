/**
 * The link's cryptography in script (`browser/script-crypto.ts`), for a page with no WebCrypto: the
 * daemon's vectors hold byte for byte, and it and WebCrypto are one to each other, so a key kept
 * under either opens under the other.
 */
import { expect, test } from 'bun:test'

import type { Crypto } from '../src/crypto/port.ts'
import { CryptoError } from '../src/crypto/port.ts'
import { scriptCrypto as script, webCrypto as web } from '../src/index.ts'
import { hex, utf8 } from '../src/protocol/bytes.ts'
import { runVectors } from './support/vectors.ts'

const some = (count: number): Uint8Array => crypto.getRandomValues(new Uint8Array(count))
const none = new Uint8Array()
const why = (step: Promise<unknown>): Promise<string> =>
  step.then(
    () => 'done',
    (error: unknown) => (error instanceof CryptoError ? error.fault : String(error)),
  )

test('every group of the interop vectors holds', async () => {
  const { results } = await runVectors(script, async (pkcs8) => pkcs8.slice(-32))
  expect(results).toEqual(Object.fromEntries(Object.keys(results).map((name) => [name, []])))
})

test('a key kept as bytes is the same under both, and the two agree on one secret', async () => {
  const pairs: readonly (readonly [Crypto, Crypto])[] = [
    [script, web],
    [web, script],
  ]
  for (const [one, other] of pairs) {
    const bare = await one.bareAgreement()
    const peer = await other.agreementKey()
    const mine = await one.agree(await one.agreementOf(bare), peer.public)
    expect(hex(mine)).toBe(hex(await other.agree(peer, bare.public)))
    expect(hex(mine)).toBe(hex(await other.agree(await other.agreementOf(bare), peer.public)))
  }
})

test('what one derives and seals the other derives and opens', async () => {
  const [key, nonce, ad, salt] = [some(32), some(12), some(9), some(8)]
  const text = utf8('a message')
  expect(await web.open(key, nonce, await script.seal(key, nonce, text, ad), ad)).toEqual(text)
  expect(await script.open(key, nonce, await web.seal(key, nonce, text, ad), ad)).toEqual(text)
  expect(await script.hmacSha256(key, text)).toEqual(await web.hmacSha256(key, text))
  expect(await script.hkdfSha256(key, salt, text, 42)).toEqual(
    await web.hkdfSha256(key, salt, text, 42),
  )
  expect(await script.pbkdf2Sha256(text, salt, 1000, 32)).toEqual(
    await web.pbkdf2Sha256(text, salt, 1000, 32),
  )
  const signer = await script.signingKey()
  expect(await web.verify(signer.public, text, await script.sign(signer, text))).toBe(true)
  expect(await script.verify(signer.public, utf8('other'), await script.sign(signer, text))).toBe(
    false,
  )
})

test('what does not open or is no key is refused as WebCrypto refuses it', async () => {
  const [key, nonce] = [some(32), some(12)]
  const sealed = await script.seal(key, nonce, utf8('x'), none)
  sealed[0] = (sealed[0] ?? 0) ^ 1
  expect(await why(script.open(key, nonce, sealed, none))).toBe('decrypt')
  expect(await why(script.agree(await script.agreementKey(), new Uint8Array(32)))).toBe('bad_key')
  expect(await why(script.agreementOf({ public: some(32), secret: some(48) }))).toBe('bad_key')
  expect(await why(script.agree(await web.agreementKey(), some(32)))).toBe('bad_key')
})

test('nothing of it asks for WebCrypto', async () => {
  Object.defineProperty(crypto, 'subtle', { configurable: true, value: undefined })
  try {
    const own = await script.agreementOf(await script.bareAgreement())
    const peer = await script.agreementKey()
    expect(await script.agree(peer, own.public)).toEqual(await script.agree(own, peer.public))
  } finally {
    Reflect.deleteProperty(crypto, 'subtle')
  }
  expect(crypto.subtle).toBeDefined()
})
