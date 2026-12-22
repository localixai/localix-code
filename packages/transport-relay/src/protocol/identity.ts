/**
 * What a person and a relay know a key by (localixd `docs/link.md`, "Keys", "Fingerprints",
 * "Admission"): a device's id, the first 16 bytes of its Ed25519 key's SHA-256 in hex, as an
 * enrolment key's in the trust log is; a Noise key's fingerprint, the first 80 bits of its SHA-256
 * as 16 base-32 characters in four groups; and the message a device signs to prove itself to a
 * relay.
 */
import type { Crypto } from '../crypto/port.ts'
import { bigEndian, concat, hex, utf8 } from './bytes.ts'
import { encode, grouped } from './crockford.ts'

export async function deviceId(crypto: Crypto, signPublic: Uint8Array): Promise<string> {
  return hex((await crypto.sha256(signPublic)).subarray(0, 16))
}

export async function fingerprint(crypto: Crypto, noisePublic: Uint8Array): Promise<string> {
  return grouped(encode(await crypto.sha256(noisePublic), 16))
}

/** What a device signs to prove itself to the relay at `origin`, under its challenge, for the
 *  bearer whose SHA-256 is `tokenHash`. */
export function proofMessage(
  origin: string,
  challenge: Uint8Array,
  tokenHash: Uint8Array,
): Uint8Array {
  const address = utf8(origin)
  return concat(
    utf8('localix-relay/1 proof'),
    Uint8Array.of(0),
    bigEndian(BigInt(address.length), 2),
    address,
    challenge,
    tokenHash,
  )
}
