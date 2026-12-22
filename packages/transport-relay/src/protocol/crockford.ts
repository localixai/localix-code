/**
 * Crockford's base 32 as the link writes fingerprints (localixd `docs/link.md`, "Fingerprints"):
 * five bits a character, most significant first, shown in groups of four.
 */

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

/** The first `count` characters of `bytes` in base 32. */
export function encode(bytes: Uint8Array, count: number): string {
  let out = ''
  for (let at = 0; at < count; at += 1) {
    let value = 0
    for (let bit = at * 5; bit < at * 5 + 5; bit += 1) {
      const byte = bytes[Math.floor(bit / 8)] ?? 0
      value = (value << 1) | ((byte >> (7 - (bit % 8))) & 1)
    }
    out += ALPHABET.charAt(value)
  }
  return out
}

/** Characters shown in groups of four, `XXXX-XXXX-XXXX`. */
export function grouped(chars: string): string {
  return chars.match(/.{1,4}/g)?.join('-') ?? ''
}
