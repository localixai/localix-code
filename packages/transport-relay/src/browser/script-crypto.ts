/**
 * The link's cryptography in script, for a page the browser gives no WebCrypto: one it does not
 * call secure, as the frame Figma opens a plugin in. The same algorithms, held to the same vectors
 * of the daemon's as WebCrypto is; the libraries are the audited `@noble` ones and nothing of the
 * arithmetic is ours. Such a page has no key handles either: a private half is bytes in its memory.
 * Randomness is the browser's own, which every page has.
 */
import { gcm } from '@noble/ciphers/aes.js'
import { ed25519, x25519 } from '@noble/curves/ed25519.js'
import { hkdf } from '@noble/hashes/hkdf.js'
import { hmac } from '@noble/hashes/hmac.js'
import { pbkdf2Async } from '@noble/hashes/pbkdf2.js'
import { sha256 } from '@noble/hashes/sha2.js'

import type { BareAgreement, Crypto, PrivateKey } from '../crypto/port.ts'
import { CryptoError } from '../crypto/port.ts'
import { strictForm } from '../crypto/strict.ts'
import { concat, same, unhex } from '../protocol/bytes.ts'
import { deflateRaw, inflateRaw } from './deflate.ts'

/** What PKCS #8 puts before an X25519 key's 32 bytes. */
const PKCS8 = unhex('302e020100300506032b656e04220420') ?? new Uint8Array()

const bytesOf = (key: PrivateKey): Uint8Array => {
  if (key instanceof Uint8Array) return key
  throw new CryptoError('bad_key', 'a key of another engine')
}

const secretOf = ({ secret }: BareAgreement): Uint8Array => {
  const [head, own] = [secret.subarray(0, PKCS8.length), secret.subarray(PKCS8.length)]
  if (own.length !== 32 || !same(head, PKCS8))
    throw new CryptoError('bad_key', 'not an X25519 key in PKCS #8')
  return own
}

function pair(): { readonly private: Uint8Array; readonly public: Uint8Array } {
  const secret = x25519.utils.randomSecretKey()
  return { private: secret, public: x25519.getPublicKey(secret) }
}

export const scriptCrypto: Crypto = {
  agreementKey: async () => pair(),
  bareAgreement: async () => {
    const made = pair()
    return { public: made.public, secret: concat(PKCS8, made.private) }
  },
  agreementOf: async (bare) => ({ private: secretOf(bare), public: bare.public }),
  agree: async (own, peer) => {
    try {
      // A peer of low order throws: its shared secret would be all zeros.
      return x25519.getSharedSecret(bytesOf(own.private), peer)
    } catch (error) {
      throw new CryptoError('bad_key', String(error))
    }
  },
  signingKey: async () => {
    const secret = ed25519.utils.randomSecretKey()
    return { private: secret, public: ed25519.getPublicKey(secret) }
  },
  sign: async (key, message) => ed25519.sign(message, bytesOf(key.private)),
  verify: async (signer, message, signature) => {
    if (!strictForm(signer, signature)) return false
    try {
      return ed25519.verify(signature, message, signer, { zip215: false })
    } catch {
      return false
    }
  },
  sha256: async (data) => sha256(data),
  hmacSha256: async (key, data) => hmac(sha256, key, data),
  hkdfSha256: async (ikm, salt, info, bytes) => hkdf(sha256, ikm, salt, info, bytes),
  pbkdf2Sha256: (password, salt, rounds, bytes) =>
    pbkdf2Async(sha256, password, salt, { c: rounds, dkLen: bytes }),
  seal: async (key, nonce, plaintext, ad) => gcm(key, nonce, ad).encrypt(plaintext),
  open: async (key, nonce, sealed, ad) => {
    try {
      return gcm(key, nonce, ad).decrypt(sealed)
    } catch (error) {
      throw new CryptoError('decrypt', String(error))
    }
  },
  deflateRaw,
  inflateRaw,
}
