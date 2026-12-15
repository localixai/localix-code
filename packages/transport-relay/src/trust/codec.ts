/**
 * The trust log's byte forms (localixd `docs/trust.md`, "Entries"): raw bytes, one byte, a
 * number as 8 bytes big-endian, a field as its length in 2 bytes big-endian then its bytes; a
 * text is a field of UTF-8, trimmed of white space, not empty, without a control character and
 * at most its limit in bytes. Reading is strict: a text that is not already in its kept form is
 * refused, so one entry has one form.
 */
import { bigEndian, concat, utf8 } from '../protocol/bytes.ts'

/** The most bytes a name, a platform and an enrolment key's label may hold. */
const LIMITS = { name: 64, platform: 16, label: 64 } as const
export type Limit = keyof typeof LIMITS

/** The white space the daemon trims (Unicode's White_Space property). */
const SPACE = '\t\n\u000B\u000C\r \u0085                 　'
const CONTROL = /\p{Cc}/u

function trimmed(text: string): string {
  let start = 0
  let end = text.length
  while (start < end && SPACE.includes(text.charAt(start))) start += 1
  while (end > start && SPACE.includes(text.charAt(end - 1))) end -= 1
  return text.slice(start, end)
}

/** A text as the log keeps it, or null when it cannot be one. */
export function keptText(text: string, limit: Limit): string | null {
  const kept = trimmed(text)
  if (kept === '' || utf8(kept).length > LIMITS[limit] || CONTROL.test(kept)) return null
  return kept
}

export class Writer {
  private readonly parts: Uint8Array[] = []

  raw(bytes: Uint8Array): this {
    this.parts.push(bytes)
    return this
  }

  byte(value: number): this {
    return this.raw(Uint8Array.of(value))
  }

  number(value: bigint): this {
    return this.raw(bigEndian(value, 8))
  }

  field(bytes: Uint8Array): this {
    return this.raw(bigEndian(BigInt(bytes.length), 2)).raw(bytes)
  }

  text(text: string): this {
    return this.field(utf8(text))
  }

  finish(): Uint8Array {
    return concat(...this.parts)
  }
}

const UTF8 = new TextDecoder('utf-8', { fatal: true })

export class Reader {
  private at = 0

  constructor(private readonly bytes: Uint8Array) {}

  take(count: number): Uint8Array | null {
    if (this.at + count > this.bytes.length) return null
    const out = this.bytes.slice(this.at, this.at + count)
    this.at += count
    return out
  }

  byte(): number | null {
    return this.take(1)?.[0] ?? null
  }

  number(): bigint | null {
    const bytes = this.take(8)
    return bytes === null ? null : bytes.reduce((value, byte) => (value << 8n) | BigInt(byte), 0n)
  }

  field(): Uint8Array | null {
    const length = this.take(2)
    return length === null ? null : this.take(((length[0] ?? 0) << 8) | (length[1] ?? 0))
  }

  text(limit: Limit): string | null {
    const field = this.field()
    if (field === null) return null
    let text: string
    try {
      text = UTF8.decode(field)
    } catch {
      return null
    }
    return keptText(text, limit) === text ? text : null
  }

  get done(): boolean {
    return this.at === this.bytes.length
  }
}
