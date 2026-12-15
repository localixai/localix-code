/**
 * Crockford's base 32 as the link writes codes and fingerprints (localixd `docs/link.md`,
 * "Pairing codes", "Fingerprints"): five bits a character, most significant first; a typed code
 * read in any case with hyphens and the spaces a page's text may hold dropped, I and L as 1, O
 * as 0; shown in groups of four.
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

/** The spaces a typed code may hold: what a page's `\s` matches. */
const SPACE = /^\s$/u

/** Exactly `count` base-32 characters read from typed text, or null. */
export function read(text: string, count: number): string | null {
  let out = ''
  for (const char of text) {
    if (char === '-' || SPACE.test(char)) continue
    for (const upper of char.toUpperCase()) {
      const known = upper === 'I' || upper === 'L' ? '1' : upper === 'O' ? '0' : upper
      if (!ALPHABET.includes(known) || known.length !== 1) return null
      out += known
      if (out.length > count) return null
    }
  }
  return out.length === count ? out : null
}

/** Characters shown in groups of four, `XXXX-XXXX-XXXX`. */
export function grouped(chars: string): string {
  return chars.match(/.{1,4}/g)?.join('-') ?? ''
}
