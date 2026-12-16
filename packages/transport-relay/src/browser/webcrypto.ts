/**
 * The link's cryptography on the platform's WebCrypto and compression streams: the same in a
 * browser, in Bun and in Node. Long-lived keys are made not extractable. Nothing else is used:
 * an engine without one of these fails, never falls back.
 */
import type { AgreementKey, Crypto, SigningKey } from '../crypto/port.ts'
import { CryptoError } from '../crypto/port.ts'
import { strictForm } from '../crypto/strict.ts'
import { freshAgreement } from './kept-key.ts'

const subtle = (): SubtleCrypto => globalThis.crypto.subtle
const buffer = (bytes: Uint8Array): ArrayBuffer =>
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer

/** A fresh Ed25519 pair, its private half a handle that cannot be read out. */
async function signingPair(): Promise<SigningKey> {
  const made = await subtle().generateKey({ name: 'Ed25519' }, false, ['sign'])
  const raw = new Uint8Array(await subtle().exportKey('raw', made.publicKey))
  return { private: made.privateKey, public: raw }
}

async function agree(own: AgreementKey, peer: Uint8Array): Promise<Uint8Array> {
  // One engine refuses a key of low order as it is imported, the others as it is used.
  try {
    const key = await subtle().importKey('raw', buffer(peer), { name: 'X25519' }, false, [])
    const bits = await subtle().deriveBits({ name: 'X25519', public: key }, own.private, 256)
    const shared = new Uint8Array(bits)
    if (shared.every((byte) => byte === 0)) throw new Error('all zero')
    return shared
  } catch (error) {
    throw new CryptoError('bad_key', String(error))
  }
}

async function hmacSha256(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const handle = await subtle().importKey(
    'raw',
    buffer(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  return new Uint8Array(await subtle().sign('HMAC', handle, buffer(data)))
}

async function aes(key: Uint8Array, usage: 'encrypt' | 'decrypt'): Promise<CryptoKey> {
  return subtle().importKey('raw', buffer(key), 'AES-GCM', false, [usage])
}

async function piped(data: Uint8Array, stream: CompressionStream | DecompressionStream) {
  return new Blob([buffer(data)]).stream().pipeThrough(stream).getReader()
}

async function inflateRaw(data: Uint8Array, limit: number): Promise<Uint8Array> {
  const reader = await piped(data, new DecompressionStream('deflate-raw'))
  const parts: Uint8Array[] = []
  let length = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.length
      if (length > limit) {
        await reader.cancel()
        throw new CryptoError('too_large', 'a body inflates past the limit')
      }
      parts.push(value)
    }
  } catch (error) {
    if (error instanceof CryptoError) throw error
    throw new CryptoError('inflate', String(error))
  }
  const out = new Uint8Array(length)
  parts.reduce((at, part) => (out.set(part, at), at + part.length), 0)
  return out
}

export const webCrypto: Crypto = {
  // Made so that a store can keep it (`kept-key.ts`): the handle handed on cannot be read out.
  agreementKey: async () => (await freshAgreement()).key,
  agree,
  signingKey: signingPair,
  sign: async (key, message) =>
    new Uint8Array(await subtle().sign('Ed25519', key.private, buffer(message))),
  verify: async (signer, message, signature) => {
    if (!strictForm(signer, signature)) return false
    try {
      const key = await subtle().importKey('raw', buffer(signer), { name: 'Ed25519' }, false, [
        'verify',
      ])
      return await subtle().verify('Ed25519', key, buffer(signature), buffer(message))
    } catch {
      return false
    }
  },
  sha256: async (data) => new Uint8Array(await subtle().digest('SHA-256', buffer(data))),
  hmacSha256,
  hkdfSha256: async (ikm, salt, info, bytes) => {
    const key = await subtle().importKey('raw', buffer(ikm), 'HKDF', false, ['deriveBits'])
    const algorithm = { name: 'HKDF', hash: 'SHA-256', salt: buffer(salt), info: buffer(info) }
    return new Uint8Array(await subtle().deriveBits(algorithm, key, bytes * 8))
  },
  pbkdf2Sha256: async (password, salt, rounds, bytes) => {
    const key = await subtle().importKey('raw', buffer(password), 'PBKDF2', false, ['deriveBits'])
    const algorithm = { name: 'PBKDF2', hash: 'SHA-256', salt: buffer(salt), iterations: rounds }
    return new Uint8Array(await subtle().deriveBits(algorithm, key, bytes * 8))
  },
  seal: async (key, nonce, plaintext, ad) => {
    const algorithm = { name: 'AES-GCM', iv: buffer(nonce), additionalData: buffer(ad) }
    return new Uint8Array(
      await subtle().encrypt(algorithm, await aes(key, 'encrypt'), buffer(plaintext)),
    )
  },
  open: async (key, nonce, sealed, ad) => {
    const algorithm = { name: 'AES-GCM', iv: buffer(nonce), additionalData: buffer(ad) }
    try {
      return new Uint8Array(
        await subtle().decrypt(algorithm, await aes(key, 'decrypt'), buffer(sealed)),
      )
    } catch (error) {
      throw new CryptoError('decrypt', String(error))
    }
  },
  deflateRaw: async (data) => {
    const reader = await piped(data, new CompressionStream('deflate-raw'))
    const parts: Uint8Array[] = []
    for (let next = await reader.read(); !next.done; next = await reader.read())
      parts.push(next.value)
    const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
    parts.reduce((at, part) => (out.set(part, at), at + part.length), 0)
    return out
  },
  inflateRaw,
}
