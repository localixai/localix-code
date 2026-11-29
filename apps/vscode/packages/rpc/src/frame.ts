/**
 * Line framing of a byte stream that arrives cut anywhere: the daemon writes one JSON message a
 * line (`localixd acp` on stdio). Bounded (LS-EVT-6): a line longer than the limit is dropped
 * whole, up to its newline, and reported, so a runaway peer cannot grow the buffer without end.
 */

/** 64 MiB, the most the daemon itself sends (its S6), counted in UTF-16 units of the text. */
export const MAX_LINE = 64 * 1024 * 1024

/** What is kept between chunks: the tail of a line not ended yet, or that one is being dropped. */
export interface FrameBuffer {
  readonly text: string
  /** The line in progress went over the limit: everything up to its newline is dropped. */
  readonly skipping: boolean
}

export interface Framed {
  readonly buffer: FrameBuffer
  /** Complete lines, without their newline or a trailing `\r`; blank ones are left out. */
  readonly lines: readonly string[]
  /** How many lines were dropped for being over the limit. */
  readonly overflows: number
}

export const EMPTY_BUFFER: FrameBuffer = { text: '', skipping: false }

function cleaned(line: string): string | null {
  const text = line.endsWith('\r') ? line.slice(0, -1) : line
  return text.trim().length === 0 ? null : text
}

/** The lines `chunk` completes, after what `buffer` held. */
export function frame(buffer: FrameBuffer, chunk: string, limit: number = MAX_LINE): Framed {
  const parts = chunk.split('\n')
  const lines: string[] = []
  let overflows = 0
  let skipping = buffer.skipping
  let head = buffer.text
  const last = parts.length - 1
  for (let at = 0; at < last; at += 1) {
    const whole = head + (parts[at] ?? '')
    head = ''
    if (skipping || whole.length > limit) {
      if (!skipping) overflows += 1
      skipping = false
      continue
    }
    const line = cleaned(whole)
    if (line !== null) lines.push(line)
  }
  const tail = head + (parts[last] ?? '')
  if (skipping) return { buffer: { text: '', skipping: true }, lines, overflows }
  if (tail.length > limit) {
    return { buffer: { text: '', skipping: true }, lines, overflows: overflows + 1 }
  }
  return { buffer: { text: tail, skipping: false }, lines, overflows }
}
