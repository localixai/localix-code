/**
 * Sealed frames refuse what a relay or a peer could change, and the cryptography never steps
 * down: a frame changed, repeated, reordered or cut fails to open and ends its direction for
 * good; a peer's key of low order is refused; an engine without a primitive fails, it is not
 * replaced by another; a fresh key's private half cannot be read out.
 */
import { expect, test } from 'bun:test'

import { handleOf, webCrypto } from '../src/browser/webcrypto.ts'
import type { Crypto } from '../src/crypto/port.ts'
import { CryptoError } from '../src/crypto/port.ts'
import { CipherState } from '../src/noise/cipher.ts'
import { FrameError, Opener, Sealer } from '../src/noise/frames.ts'
import { utf8 } from '../src/protocol/bytes.ts'

const KEY = new Uint8Array(32).fill(7)
const pair = () =>
  [
    new Sealer(webCrypto, new CipherState(webCrypto, KEY)),
    new Opener(webCrypto, new CipherState(webCrypto, KEY)),
  ] as const

const fault = (step: Promise<unknown>) =>
  step.then(
    () => 'opened',
    (error: unknown) => (error instanceof FrameError ? error.fault : String(error)),
  )

test('a changed frame fails, and the direction stays ended for the good ones after it', async () => {
  const [sealer, opener] = pair()
  const first = await sealer.seal(utf8('one'))
  const second = await sealer.seal(utf8('two'))
  const changed = first.slice()
  changed[0] = (changed[0] ?? 0) ^ 1
  expect(await fault(opener.open(changed))).toBe('decrypt')
  expect(await fault(opener.open(second))).toBe('decrypt')
})

test('a repeated, a reordered and a cut frame fail to open', async () => {
  for (const wrong of ['repeat', 'reorder', 'cut'] as const) {
    const [sealer, opener] = pair()
    const first = await sealer.seal(utf8('one'))
    const second = await sealer.seal(utf8('two'))
    if (wrong === 'repeat') {
      await opener.open(first)
      expect(await fault(opener.open(first))).toBe('decrypt')
    } else if (wrong === 'reorder') {
      expect(await fault(opener.open(second))).toBe('decrypt')
    } else {
      expect(await fault(opener.open(first.subarray(0, 10)))).toBe('malformed')
    }
  }
})

test('a large body goes deflated and comes back whole; one past the limit is refused', async () => {
  const [sealer, opener] = pair()
  const body = utf8('{"jsonrpc":"2.0","method":"session/update"} '.repeat(200))
  const frame = await sealer.seal(body)
  expect(frame.length).toBeLessThan(body.length)
  expect(await opener.open(frame)).toEqual(body)
  const small = new Sealer(webCrypto, new CipherState(webCrypto, KEY), {
    maxBodyBytes: 4,
    rekeyEvery: 2n ** 20n,
    deflate: true,
  })
  expect(await fault(small.seal(utf8('12345')))).toBe('too_large')
})

test('a key of low order is refused, and a fresh key cannot be read out', async () => {
  const own = await webCrypto.agreementKey()
  const refused = await webCrypto.agree(own, new Uint8Array(32)).then(
    () => 'agreed',
    (error: unknown) => (error instanceof CryptoError ? error.fault : String(error)),
  )
  expect(refused).toBe('bad_key')
  const signing = await webCrypto.signingKey()
  for (const key of [own.private, signing.private].map(handleOf)) {
    expect(key.extractable).toBe(false)
    expect(
      await crypto.subtle.exportKey('pkcs8', key).then(
        () => 'read',
        () => 'refused',
      ),
    ).toBe('refused')
  }
})

test('an engine without a primitive fails, nothing stands in for it', async () => {
  const missing = new Error('X25519 is not supported')
  const engine: Crypto = { ...webCrypto, agreementKey: () => Promise.reject(missing) }
  expect(
    await engine.agreementKey().then(
      () => 'made',
      (error: unknown) => error,
    ),
  ).toBe(missing)
})
