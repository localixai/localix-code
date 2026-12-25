/**
 * How long a message the client sends may be. The daemon ends a connection on a longer line, and the
 * relay a stream, with every chat on it: so such a message is not sent, and what was asked fails
 * alone, with the reason (`connect.ts`).
 */

/** A JSON-RPC error with its reason. */
export interface TooLong {
  readonly code: number
  readonly message: string
  readonly data: { readonly reason: string }
}

const MIB = 1024 * 1024

/** 32 MiB, the most the daemon takes in one message (S6), in bytes. */
export const MAX_SENT = 32 * MIB

/** How many bytes `text` is in UTF-8. */
function bytesOf(text: string): number {
  let bytes = text.length
  for (let at = 0; at < text.length; at += 1) {
    const unit = text.charCodeAt(at)
    // Two units of a pair are four bytes together; any other past U+07FF is three.
    if (unit > 0x7ff && (unit < 0xd800 || unit > 0xdfff)) bytes += 2
    else if (unit > 0x7f) bytes += 1
  }
  return bytes
}

/** Why `text` cannot be sent; null when it can. */
export function tooLong(text: string, most: number = MAX_SENT): TooLong | null {
  // No unit is more than three bytes: a short message, as nearly every one is, is not counted.
  if (text.length * 3 <= most) return null
  const bytes = bytesOf(text)
  if (bytes <= most) return null
  const [is, carries] = [Math.ceil(bytes / MIB), Math.floor(most / MIB)]
  const reason = `it is ${is} MiB, and one message carries at most ${carries} MiB`
  return { code: -32602, message: 'Invalid params', data: { reason } }
}
