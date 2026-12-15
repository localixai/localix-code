/**
 * What a strict Ed25519 verifier refuses before it checks the equation (RFC 8032 §5.1.7 with the
 * daemon's rule, `verify_strict`): a public key or an `R` of small order or written in a
 * non-canonical form, and an `S` not below the group's order `L`. Engines differ on these; the
 * page refuses them all, so it never takes a log entry the daemon refuses.
 */
import { hex } from '../protocol/bytes.ts'

/** The eight points of small order in their canonical form. */
const SMALL_ORDER = new Set([
  '0100000000000000000000000000000000000000000000000000000000000000',
  'ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f',
  '0000000000000000000000000000000000000000000000000000000000000000',
  '0000000000000000000000000000000000000000000000000000000000000080',
  '26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05',
  '26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc85',
  'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a',
  'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac03fa',
])

const P = 2n ** 255n - 19n
const L = 2n ** 252n + 27742317777372353535851937790883648493n

function littleEndian(bytes: Uint8Array): bigint {
  let value = 0n
  for (let at = bytes.length - 1; at >= 0; at -= 1) value = (value << 8n) | BigInt(bytes[at] ?? 0)
  return value
}

/** Whether a point's 32 bytes are canonical (`y < p`) and not of small order. */
function fullPoint(bytes: Uint8Array): boolean {
  const y = littleEndian(bytes) & (2n ** 255n - 1n)
  return bytes.length === 32 && y < P && !SMALL_ORDER.has(hex(bytes))
}

/** Whether a signature and its signer pass the strict checks the equation comes after. */
export function strictForm(signer: Uint8Array, signature: Uint8Array): boolean {
  return (
    signature.length === 64 &&
    fullPoint(signer) &&
    fullPoint(signature.subarray(0, 32)) &&
    littleEndian(signature.subarray(32)) < L
  )
}
