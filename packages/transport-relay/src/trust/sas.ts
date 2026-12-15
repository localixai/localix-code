/**
 * The short code of an enrolment, by commit then reveal (localixd `docs/trust.md`,
 * "Enrolment"): the newcomer commits to its ephemeral key before it sees the approver's, the
 * approver signs its own, then the newcomer reveals. The code is six digits from
 * HKDF-SHA256(salt = transcript hash, ikm = X25519 of the two ephemerals).
 */
import type { Crypto } from '../crypto/port.ts'
import { utf8 } from '../protocol/bytes.ts'
import { Writer } from './codec.ts'

const COMMIT = utf8('localix-sas/1 commit\0')
const ACC = utf8('localix-sas/1 acc\0')
const T = utf8('localix-sas/1 T\0')
const CODE_INFO = utf8('localix-sas/1 code')
const POP = utf8('localix-sas/1 pop\0')

export async function commitment(
  crypto: Crypto,
  rid: Uint8Array,
  sign: Uint8Array,
  ephemeral: Uint8Array,
) {
  return crypto.sha256(new Writer().raw(COMMIT).raw(rid).raw(sign).raw(ephemeral).finish())
}

/** What the approver signs: the request, the commitment and its own ephemeral key. */
export function accMessage(rid: Uint8Array, commit: Uint8Array, ephemeral: Uint8Array): Uint8Array {
  return new Writer().raw(ACC).raw(rid).raw(commit).raw(ephemeral).finish()
}

export interface Transcript {
  readonly rid: Uint8Array
  readonly sign: Uint8Array
  readonly noise: Uint8Array
  readonly approver: Uint8Array
  readonly commit: Uint8Array
  readonly newcomerEphemeral: Uint8Array
  readonly approverEphemeral: Uint8Array
  readonly name: string
  readonly platform: string
}

export async function transcriptHash(crypto: Crypto, t: Transcript): Promise<Uint8Array> {
  const bytes = new Writer()
    .raw(T)
    .raw(t.rid)
    .raw(t.sign)
    .raw(t.noise)
    .raw(t.approver)
    .raw(t.commit)
    .raw(t.newcomerEphemeral)
    .raw(t.approverEphemeral)
    .text(t.name)
    .text(t.platform)
    .finish()
  return crypto.sha256(bytes)
}

/** What the newcomer signs to prove it holds its key in this enrolment. */
export const sasPopMessage = (transcript: Uint8Array): Uint8Array =>
  new Writer().raw(POP).raw(transcript).finish()

/** The six digits, 0 to 999 999. */
export async function code(
  crypto: Crypto,
  shared: Uint8Array,
  transcript: Uint8Array,
): Promise<number> {
  const okm = await crypto.hkdfSha256(shared, transcript, CODE_INFO, 8)
  const value = okm.reduce((sum, byte) => (sum << 8n) | BigInt(byte), 0n)
  return Number(value % 1_000_000n)
}

/** The code as a person reads it, `123 456`. */
export const shownCode = (value: number): string => {
  const digits = String(value).padStart(6, '0')
  return `${digits.slice(0, 3)} ${digits.slice(3)}`
}
