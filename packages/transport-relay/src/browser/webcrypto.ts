/**
 * The link's cryptography on the platform's WebCrypto and compression streams: the same in a
 * browser, in Bun and in Node. Long-lived keys are made not extractable. Nothing else is used:
 * an engine without one of these fails, never falls back.
 */
import type { AgreementKey, Crypto, PrivateKey, SigningKey } from '../crypto/port.ts'
import { CryptoError } from '../crypto/port.ts'
import { strictForm } from '../crypto/strict.ts'
import { plain } from '../protocol/bytes.ts'
import { deflateRaw, inflateRaw } from './deflate.ts'
import { agreementOf, bareAgreement, freshAgreement } from './kept-key.ts'

const subtle = (): SubtleCrypto => globalThis.crypto.subtle

/** A fresh Ed25519 pair, its private half a handle that cannot be read out. */
async function signingPair(): Promise<SigningKey> {
  const made = await subtle().generateKey({ name: 'Ed25519' }, false, ['sign'])
  const raw = new Uint8Array(await subtle().exportKey('raw', made.publicKey))
  return { private: made.privateKey, public: raw }
}

/** The engine's handle of a key; a key held as bytes is another engine's. */
export function handleOf(key: PrivateKey): CryptoKey {
  if (key instanceof Uint8Array) throw new CryptoError('bad_key', 'a key of another engine')
  return key
}

async function agree(own: AgreementKey, peer: Uint8Array): Promise<Uint8Array> {
  // One engine refuses a key of low order as it is imported, the others as it is used.
  try {
    const key = await subtle().importKey('raw', plain(peer), { name: 'X25519' }, false, [])
    const bits = await subtle().deriveBits(
      { name: 'X25519', public: key },
      handleOf(own.private),
      256,
    )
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
    plain(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  return new Uint8Array(await subtle().sign('HMAC', handle, plain(data)))
}

/** Each AES key's handle while its bytes live: a cipher holds one array until its rekey makes
 *  the next, so a key is imported once and not for every record. */
const handles = new WeakMap<Uint8Array, Promise<CryptoKey>>()

function aes(key: Uint8Array): Promise<CryptoKey> {
  const kept = handles.get(key)
  if (kept) return kept
  const usages = ['encrypt', 'decrypt'] as const
  const made = subtle().importKey('raw', plain(key), 'AES-GCM', false, usages)
  handles.set(key, made)
  return made
}

export const webCrypto: Crypto = {
  // Made so that a store can keep it (`kept-key.ts`): the handle handed on cannot be read out.
  agreementKey: async () => (await freshAgreement()).key,
  bareAgreement,
  agreementOf,
  agree,
  signingKey: signingPair,
  sign: async (key, message) =>
    new Uint8Array(await subtle().sign('Ed25519', handleOf(key.private), plain(message))),
  verify: async (signer, message, signature) => {
    if (!strictForm(signer, signature)) return false
    try {
      const key = await subtle().importKey('raw', plain(signer), { name: 'Ed25519' }, false, [
        'verify',
      ])
      return await subtle().verify('Ed25519', key, plain(signature), plain(message))
    } catch {
      return false
    }
  },
  sha256: async (data) => new Uint8Array(await subtle().digest('SHA-256', plain(data))),
  hmacSha256,
  hkdfSha256: async (ikm, salt, info, bytes) => {
    const key = await subtle().importKey('raw', plain(ikm), 'HKDF', false, ['deriveBits'])
    const algorithm = { name: 'HKDF', hash: 'SHA-256', salt: plain(salt), info: plain(info) }
    return new Uint8Array(await subtle().deriveBits(algorithm, key, bytes * 8))
  },
  pbkdf2Sha256: async (password, salt, rounds, bytes) => {
    const key = await subtle().importKey('raw', plain(password), 'PBKDF2', false, ['deriveBits'])
    const algorithm = { name: 'PBKDF2', hash: 'SHA-256', salt: plain(salt), iterations: rounds }
    return new Uint8Array(await subtle().deriveBits(algorithm, key, bytes * 8))
  },
  seal: async (key, nonce, plaintext, ad) => {
    const algorithm = { name: 'AES-GCM', iv: plain(nonce), additionalData: plain(ad) }
    return new Uint8Array(await subtle().encrypt(algorithm, await aes(key), plain(plaintext)))
  },
  open: async (key, nonce, sealed, ad) => {
    const algorithm = { name: 'AES-GCM', iv: plain(nonce), additionalData: plain(ad) }
    try {
      return new Uint8Array(await subtle().decrypt(algorithm, await aes(key), plain(sealed)))
    } catch (error) {
      throw new CryptoError('decrypt', String(error))
    }
  },
  deflateRaw,
  inflateRaw,
}
