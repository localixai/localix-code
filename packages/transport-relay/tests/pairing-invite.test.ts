/**
 * A code made for another device (localixd `docs/link.md`, "Pairing codes"): twelve base-32
 * characters from 60 random bits, read back as the same code, and the invite localixd takes for
 * it equal to the recorded vector's nameplate and key.
 */
import { expect, test } from 'bun:test'

import { webCrypto } from '../src/browser/webcrypto.ts'
import { newPairingCode, pairingCode, pairingInvite } from '../src/protocol/identity.ts'

test('a new code is twelve characters in three groups, read back as itself', () => {
  const code = newPairingCode(new Uint8Array([0xff, 0, 0x12, 0x34, 0x56, 0x78, 0x9a, 0xbc]))
  expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/)
  expect(code.startsWith('ZW')).toBe(true)
  expect(pairingCode(code.toLowerCase())).toBe(code)
  expect(() => newPairingCode(new Uint8Array(7))).toThrow(RangeError)
})

test("the invite of a code is the recorded vector's nameplate and key", async () => {
  expect(await pairingInvite(webCrypto, '7K3M-9QPX-T2HV')).toEqual({
    nameplate: '0121137c3eb14b8d52a51d92c8b59e12',
    psk: 'cc5515534fa912e1cd5be139f7f71fb1ae470c6daac4d3996a78762d1e51a960',
  })
})
