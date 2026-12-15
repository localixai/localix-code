/**
 * Bytes as the link's formats write them (localixd `docs/link.md`): lower-case hex, base64url
 * without padding, UTF-8, joined parts and big-endian numbers. Pure: no platform.
 */

export function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** The bytes of lower-case or upper-case hex, or null for anything else. */
export function unhex(text: string): Uint8Array | null {
  if (text.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(text)) return null
  return Uint8Array.from({ length: text.length / 2 }, (_, at) =>
    Number.parseInt(text.slice(at * 2, at * 2 + 2), 16),
  )
}

const URL_SAFE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

export function base64url(bytes: Uint8Array): string {
  let out = ''
  for (let at = 0; at < bytes.length; at += 3) {
    const [a = 0, b = 0, c = 0] = [bytes[at], bytes[at + 1], bytes[at + 2]]
    const word = (a << 16) | (b << 8) | c
    const chars = Math.min(4, Math.ceil(((bytes.length - at) * 8) / 6))
    for (let shift = 18, n = 0; n < chars; shift -= 6, n += 1) {
      out += URL_SAFE.charAt((word >> shift) & 63)
    }
  }
  return out
}

/** The bytes of base64url without padding, or null for anything else. */
export function unbase64url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return null
  const out: number[] = []
  let word = 0
  let bits = 0
  for (const char of text) {
    word = ((word << 6) | URL_SAFE.indexOf(char)) & 0xffff
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out.push((word >> bits) & 255)
    }
  }
  // Padding bits left over must be zero, so each byte string has one text.
  if ((word & ((1 << bits) - 1)) !== 0) return null
  return Uint8Array.from(out)
}

export const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text)

export function concat(...parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

/** `value` as `size` bytes big-endian (`size` 2 or 8). */
export function bigEndian(value: bigint, size: 2 | 8): Uint8Array {
  const out = new Uint8Array(size)
  let left = value
  for (let at = size - 1; at >= 0; at -= 1) {
    out[at] = Number(left & 255n)
    left >>= 8n
  }
  return out
}
