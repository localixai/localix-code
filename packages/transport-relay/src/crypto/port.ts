/**
 * What the link asks of cryptography (localixd `docs/link.md`, "End to end"), as one port: the
 * rest of the package names no implementation. The browser's is WebCrypto
 * (`browser/webcrypto.ts`); nothing falls back to a weaker one. A long-lived key is a handle its
 * holder cannot read out; a session's keys are bytes, made and dropped by the handshake.
 */

/** Why a cryptographic step refused: a peer's key that agrees with nothing (low order), a frame
 *  that does not open, a body that does not inflate or inflates past the limit. */
export type CryptoFault = 'bad_key' | 'decrypt' | 'inflate' | 'too_large'

export class CryptoError extends Error {
  constructor(
    readonly fault: CryptoFault,
    detail: string,
  ) {
    super(`${fault}: ${detail}`)
  }
}

/** An X25519 key pair: its private half a handle, its public half the 32 bytes peers see. */
export interface AgreementKey {
  readonly private: CryptoKey
  readonly public: Uint8Array
}

/** An Ed25519 key pair: its private half a handle, its public half the 32 bytes peers see. */
export interface SigningKey {
  readonly private: CryptoKey
  readonly public: Uint8Array
}

export interface Crypto {
  /** A fresh X25519 key pair whose private half cannot be read out. */
  readonly agreementKey: () => Promise<AgreementKey>
  /** X25519 with `peer`; `bad_key` for a key of low order. */
  readonly agree: (own: AgreementKey, peer: Uint8Array) => Promise<Uint8Array>
  /** A fresh Ed25519 key pair whose private half cannot be read out. */
  readonly signingKey: () => Promise<SigningKey>
  readonly sign: (key: SigningKey, message: Uint8Array) => Promise<Uint8Array>
  /** Whether `signature` is `signer`'s over `message`, as strictly as the daemon checks it:
   *  a signer or a commitment of small order, a non-canonical one or an `S` past the group's
   *  order is refused before the engine is asked. */
  readonly verify: (
    signer: Uint8Array,
    message: Uint8Array,
    signature: Uint8Array,
  ) => Promise<boolean>
  readonly sha256: (data: Uint8Array) => Promise<Uint8Array>
  readonly hmacSha256: (key: Uint8Array, data: Uint8Array) => Promise<Uint8Array>
  readonly hkdfSha256: (
    ikm: Uint8Array,
    salt: Uint8Array,
    info: Uint8Array,
    bytes: number,
  ) => Promise<Uint8Array>
  readonly pbkdf2Sha256: (
    password: Uint8Array,
    salt: Uint8Array,
    rounds: number,
    bytes: number,
  ) => Promise<Uint8Array>
  /** AES-256-GCM under `key` and a 12-byte `nonce`: the ciphertext and its 16-byte tag. */
  readonly seal: (
    key: Uint8Array,
    nonce: Uint8Array,
    plaintext: Uint8Array,
    ad: Uint8Array,
  ) => Promise<Uint8Array>
  /** The plaintext of `sealed`; `decrypt` when it does not open. */
  readonly open: (
    key: Uint8Array,
    nonce: Uint8Array,
    sealed: Uint8Array,
    ad: Uint8Array,
  ) => Promise<Uint8Array>
  readonly deflateRaw: (data: Uint8Array) => Promise<Uint8Array>
  /** The bytes `data` inflates to; `inflate` for a stream that is not one whole deflate-raw
   *  stream, `too_large` the moment it passes `limit` bytes. */
  readonly inflateRaw: (data: Uint8Array, limit: number) => Promise<Uint8Array>
}
