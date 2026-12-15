/**
 * Noise's SymmetricState for `25519_AESGCM_SHA256` (the Noise Protocol Framework, rev. 34,
 * §5.2): the chaining key and the handshake hash, `MixHash`, `MixKey` by Noise's HKDF (HMAC-SHA256
 * chained, two outputs), and the handshake's AES-256-GCM with the hash as associated data and the
 * nonce four zero bytes and a 64-bit big-endian counter; `MixKeyAndHash` (three outputs) for a
 * pre-shared key. Only what the two patterns spoken, `IK` and `XXpsk3`, need.
 */
import type { Crypto } from '../crypto/port.ts'
import { bigEndian, concat, utf8 } from '../protocol/bytes.ts'

const HASH_BYTES = 32
const EMPTY = new Uint8Array()

const nonceOf = (n: bigint): Uint8Array => concat(new Uint8Array(4), bigEndian(n, 8))

/** Noise's HKDF with two outputs: HMAC(HMAC(ck, ikm), 0x01), then (…, out1 || 0x02). */
async function hkdf2(
  crypto: Crypto,
  ck: Uint8Array,
  ikm: Uint8Array,
): Promise<[Uint8Array, Uint8Array]> {
  const temp = await crypto.hmacSha256(ck, ikm)
  const first = await crypto.hmacSha256(temp, Uint8Array.of(1))
  const second = await crypto.hmacSha256(temp, concat(first, Uint8Array.of(2)))
  return [first, second]
}

/** Noise's HKDF with three outputs, for `MixKeyAndHash`. */
async function hkdf3(
  crypto: Crypto,
  ck: Uint8Array,
  ikm: Uint8Array,
): Promise<[Uint8Array, Uint8Array, Uint8Array]> {
  const temp = await crypto.hmacSha256(ck, ikm)
  const first = await crypto.hmacSha256(temp, Uint8Array.of(1))
  const second = await crypto.hmacSha256(temp, concat(first, Uint8Array.of(2)))
  const third = await crypto.hmacSha256(temp, concat(second, Uint8Array.of(3)))
  return [first, second, third]
}

export class Symmetric {
  private key: Uint8Array | null = null
  private n = 0n

  private constructor(
    private readonly crypto: Crypto,
    private ck: Uint8Array,
    private h: Uint8Array,
  ) {}

  /** `InitializeSymmetric(protocol_name)`: the name padded to 32 bytes, or its hash if longer. */
  static async start(crypto: Crypto, name: string): Promise<Symmetric> {
    const bytes = utf8(name)
    const h =
      bytes.length <= HASH_BYTES
        ? concat(bytes, new Uint8Array(HASH_BYTES - bytes.length))
        : await crypto.sha256(bytes)
    return new Symmetric(crypto, h, h)
  }

  /** The handshake hash so far. */
  get hash(): Uint8Array {
    return this.h
  }

  async mixHash(data: Uint8Array): Promise<void> {
    this.h = await this.crypto.sha256(concat(this.h, data))
  }

  async mixKey(ikm: Uint8Array): Promise<void> {
    const [ck, key] = await hkdf2(this.crypto, this.ck, ikm)
    this.ck = ck
    this.key = key
    this.n = 0n
  }

  /** `MixKeyAndHash(psk)`: the pre-shared key into both the chaining key and the hash. */
  async mixKeyAndHash(ikm: Uint8Array): Promise<void> {
    const [ck, hashed, key] = await hkdf3(this.crypto, this.ck, ikm)
    this.ck = ck
    await this.mixHash(hashed)
    this.key = key
    this.n = 0n
  }

  async encryptAndHash(plaintext: Uint8Array): Promise<Uint8Array> {
    const sealed = this.key
      ? await this.crypto.seal(this.key, nonceOf(this.take()), plaintext, this.h)
      : plaintext
    await this.mixHash(sealed)
    return sealed
  }

  /** The plaintext of `sealed`; `decrypt` when it does not open under the hash so far. */
  async decryptAndHash(sealed: Uint8Array): Promise<Uint8Array> {
    const plaintext = this.key
      ? await this.crypto.open(this.key, nonceOf(this.take()), sealed, this.h)
      : sealed
    await this.mixHash(sealed)
    return plaintext
  }

  /** `Split()`: the key from the initiator and the key to it. */
  split(): Promise<[Uint8Array, Uint8Array]> {
    return hkdf2(this.crypto, this.ck, EMPTY)
  }

  private take(): bigint {
    const n = this.n
    this.n = n + 1n
    return n
  }
}
