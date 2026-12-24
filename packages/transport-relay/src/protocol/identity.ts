/**
 * What a person and a relay know a key by (localixd `docs/link.md`, "Keys", "Fingerprints",
 * "Pairing codes", "Admission"): a device's id, the first 16 bytes of its Ed25519 key's SHA-256 in hex, as an
 * enrolment key's in the trust log is; a Noise key's fingerprint, the first 80 bits of its SHA-256
 * as 16 base-32 characters in four groups; a pairing code's nameplate and pre-shared key; and the
 * message a device signs to prove itself to a relay.
 */
import type { Crypto } from '../crypto/port.ts'
import { bigEndian, concat, hex, utf8 } from './bytes.ts'
import { encode, grouped, read } from './crockford.ts'

export async function deviceId(crypto: Crypto, signPublic: Uint8Array): Promise<string> {
  return hex((await crypto.sha256(signPublic)).subarray(0, 16))
}

export async function fingerprint(crypto: Crypto, noisePublic: Uint8Array): Promise<string> {
  return grouped(encode(await crypto.sha256(noisePublic), 16))
}

/** A typed pairing code as `XXXX-XXXX-XXXX`, or null when it is not one. */
export function pairingCode(text: string): string | null {
  const chars = read(text, 12)
  return chars === null ? null : grouped(chars)
}

const PAIRING_SALT = 'localix-pair/1'
const PAIRING_ROUNDS = 200_000

/** A code's nameplate (16 bytes, which the relay may see) and pre-shared key (32). */
export async function pairingKeys(
  crypto: Crypto,
  code: string,
): Promise<{ readonly nameplate: Uint8Array; readonly psk: Uint8Array }> {
  const chars = utf8(code.replaceAll('-', ''))
  const k = await crypto.pbkdf2Sha256(chars, utf8(PAIRING_SALT), PAIRING_ROUNDS, 32)
  const none = new Uint8Array()
  return {
    nameplate: await crypto.hkdfSha256(k, none, utf8('nameplate'), 16),
    psk: await crypto.hkdfSha256(k, none, utf8('psk'), 32),
  }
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
