/**
 * Keys from a vector's seed, for tests alone: the package makes only fresh keys, never one from
 * bytes. A seed of `nn` is 32 bytes of `0xnn`, as the daemon's vectors write it.
 */
import type { AgreementKey, SigningKey } from '../../src/crypto/port.ts'
import { concat, unhex } from '../../src/protocol/bytes.ts'

const ED25519_PKCS8 = '302e020100300506032b657004220420'
const X25519_PKCS8 = '302e020100300506032b656e04220420'

const bytes = (text: string): Uint8Array<ArrayBuffer> => {
  const read = unhex(text)
  if (read === null) throw new Error(`not hex: ${text}`)
  return read.slice()
}

/** 32 bytes of `0x<byte>`. */
export const seed = (byte: string): Uint8Array => bytes(byte.repeat(32))

async function fromSeed(prefix: string, secret: Uint8Array, algorithm: 'Ed25519' | 'X25519') {
  const der = concat(bytes(prefix), secret).slice()
  const usages: KeyUsage[] = algorithm === 'Ed25519' ? ['sign'] : ['deriveBits']
  const key = await crypto.subtle.importKey('pkcs8', der, { name: algorithm }, true, usages)
  const jwk = await crypto.subtle.exportKey('jwk', key)
  const raw = Uint8Array.from(atob((jwk.x ?? '').replaceAll('-', '+').replaceAll('_', '/')), (c) =>
    c.charCodeAt(0),
  )
  return { private: key, public: raw }
}

export const seededSigningKey = (secret: Uint8Array): Promise<SigningKey> =>
  fromSeed(ED25519_PKCS8, secret, 'Ed25519')
export const seededAgreementKey = (secret: Uint8Array): Promise<AgreementKey> =>
  fromSeed(X25519_PKCS8, secret, 'X25519')
