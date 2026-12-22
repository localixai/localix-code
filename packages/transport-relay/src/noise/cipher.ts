/**
 * One direction's cipher after the handshake (localixd `docs/link.md`, "Sealed frames"):
 * AES-256-GCM, the nonce four zero bytes and the message counter as 64 bits big-endian from 0,
 * no associated data; `rekey` makes the next key the first 32 bytes of 32 zero bytes sealed
 * under the nonce 2^64 - 1, and the counter goes on. The counter never reaches 2^64 - 1.
 */
import type { Crypto } from '../crypto/port.ts'
import { bigEndian, concat } from '../protocol/bytes.ts'

const REKEY_NONCE = 2n ** 64n - 1n
const NONE = new Uint8Array()

/** The 12-byte nonce of counter `n`. */
export const nonceOf = (n: bigint): Uint8Array => concat(new Uint8Array(4), bigEndian(n, 8))

export class CipherState {
  private key: Uint8Array
  private next = 0n

  constructor(
    private readonly crypto: Crypto,
    key: Uint8Array,
  ) {
    this.key = key
  }

  /** The counter the next message takes. */
  get nonce(): bigint {
    return this.next
  }

  async encrypt(plaintext: Uint8Array): Promise<Uint8Array> {
    return this.crypto.seal(this.key, nonceOf(this.take()), plaintext, NONE)
  }

  async decrypt(sealed: Uint8Array): Promise<Uint8Array> {
    return this.crypto.open(this.key, nonceOf(this.take()), sealed, NONE)
  }

  async rekey(): Promise<void> {
    const sealed = await this.crypto.seal(this.key, nonceOf(REKEY_NONCE), new Uint8Array(32), NONE)
    this.key = sealed.slice(0, 32)
  }

  private take(): bigint {
    if (this.next === REKEY_NONCE) throw new Error('the cipher is exhausted')
    const n = this.next
    this.next = n + 1n
    return n
  }
}
