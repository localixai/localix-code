/**
 * Terminal output as ACP says it: bytes in base64, each chunk encoded on its own, read here as
 * UTF-8 without the runtime's decoders (S4). A character cut between two chunks waits as the
 * bytes `rest` gives until the next one; a byte that is no character reads as U+FFFD.
 */

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
/** The six bits each character stands for, by its code; `=` stands for none. */
const VALUE = new Uint8Array(128)
for (let at = 0; at < ALPHABET.length; at += 1) VALUE[ALPHABET.charCodeAt(at)] = at
const bitsAt = (data: string, at: number): number => VALUE[data.charCodeAt(at)] ?? 0
const SHAPE = /^[A-Za-z0-9+/]*={0,2}$/
const REPLACEMENT = 0xfffd

/** The bytes `data` encodes, or null when it is not base64. */
export function fromBase64(data: string): number[] | null {
  if (data.length % 4 !== 0 || !SHAPE.test(data)) return null
  const bytes: number[] = []
  for (let at = 0; at < data.length; at += 4) {
    const bits =
      (bitsAt(data, at) << 18) |
      (bitsAt(data, at + 1) << 12) |
      (bitsAt(data, at + 2) << 6) |
      bitsAt(data, at + 3)
    bytes.push((bits >> 16) & 0xff)
    if (data[at + 2] !== '=') bytes.push((bits >> 8) & 0xff)
    if (data[at + 3] !== '=') bytes.push(bits & 0xff)
  }
  return bytes
}

interface Lead {
  /** Bytes the sequence takes. */
  readonly size: number
  /** The range its second byte must fall in (WHATWG's decoder). */
  readonly low: number
  readonly high: number
}

/** What a lead byte starts, or null when it starts no sequence. */
function lead(byte: number): Lead | null {
  if (byte < 0x80) return { size: 1, low: 0, high: 0 }
  if (byte >= 0xc2 && byte <= 0xdf) return { size: 2, low: 0x80, high: 0xbf }
  if (byte === 0xe0) return { size: 3, low: 0xa0, high: 0xbf }
  if (byte === 0xed) return { size: 3, low: 0x80, high: 0x9f }
  if (byte >= 0xe1 && byte <= 0xef) return { size: 3, low: 0x80, high: 0xbf }
  if (byte === 0xf0) return { size: 4, low: 0x90, high: 0xbf }
  if (byte === 0xf4) return { size: 4, low: 0x80, high: 0x8f }
  if (byte >= 0xf1 && byte <= 0xf3) return { size: 4, low: 0x80, high: 0xbf }
  return null
}

/** How many bytes from `at` belong to the sequence `start` begins: whole when it is `start.size`. */
function taken(bytes: readonly number[], at: number, start: Lead): number {
  let count = 1
  while (count < start.size) {
    const byte = bytes[at + count]
    if (byte === undefined) return count
    const [low, high] = count === 1 ? [start.low, start.high] : [0x80, 0xbf]
    if (byte < low || byte > high) return count
    count += 1
  }
  return count
}

function point(bytes: readonly number[], at: number, size: number): number {
  const first = bytes[at] ?? 0
  let code = size === 1 ? first : first & (0xff >> (size + 1))
  for (let next = 1; next < size; next += 1) code = (code << 6) | ((bytes[at + next] ?? 0) & 0x3f)
  return code
}

export interface Read {
  readonly text: string
  /** The bytes of a character the chunk did not finish. */
  readonly rest: number[]
}

/**
 * `bytes` as text, as WHATWG's UTF-8 decoder reads them: a sequence broken off reads as one
 * U+FFFD and the byte that broke it is read again; one cut at the end is left in `rest`.
 */
export function utf8(bytes: readonly number[]): Read {
  const points: number[] = []
  let at = 0
  while (at < bytes.length) {
    const start = lead(bytes[at] ?? 0)
    if (start === null) {
      points.push(REPLACEMENT)
      at += 1
      continue
    }
    const count = taken(bytes, at, start)
    if (count < start.size && at + count >= bytes.length) {
      return { text: text(points), rest: bytes.slice(at) }
    }
    points.push(count === start.size ? point(bytes, at, start.size) : REPLACEMENT)
    at += count
  }
  return { text: text(points), rest: [] }
}

function text(points: readonly number[]): string {
  let out = ''
  for (let at = 0; at < points.length; at += 4096) {
    out += String.fromCodePoint(...points.slice(at, at + 4096))
  }
  return out
}

/** One piece of output: base64 read as UTF-8 after the bytes `carry` left; other text as is. */
export function decodeOutput(data: string, carry: readonly number[]): Read {
  const bytes = fromBase64(data)
  if (bytes === null) return { text: data, rest: [] }
  return utf8(carry.length === 0 ? bytes : [...carry, ...bytes])
}
