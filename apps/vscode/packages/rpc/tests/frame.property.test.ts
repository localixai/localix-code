/**
 * The framer's properties (S11): however a stream is cut into chunks, the same lines come out,
 * and a line over the limit is dropped whole without touching its neighbours.
 */
import { describe, expect, test } from 'bun:test'
import * as fc from 'fast-check'

import type { FrameBuffer } from '../src/frame.ts'
import { EMPTY_BUFFER, frame } from '../src/frame.ts'

function run(chunks: readonly string[], limit?: number) {
  let buffer: FrameBuffer = EMPTY_BUFFER
  const lines: string[] = []
  let overflows = 0
  for (const chunk of chunks) {
    const framed = limit === undefined ? frame(buffer, chunk) : frame(buffer, chunk, limit)
    buffer = framed.buffer
    lines.push(...framed.lines)
    overflows += framed.overflows
  }
  return { lines, overflows, buffer }
}

/** `text` cut at the given points. */
function cut(text: string, points: readonly number[]): string[] {
  const at = [...new Set(points.map((point) => point % (text.length + 1)))].toSorted(
    (a, b) => a - b,
  )
  const chunks: string[] = []
  let from = 0
  for (const point of at) {
    chunks.push(text.slice(from, point))
    from = point
  }
  chunks.push(text.slice(from))
  return chunks
}

const line = fc.string({ unit: fc.constantFrom('a', 'b', '{', '"', ' ', 'é', '\r'), maxLength: 12 })

describe('frame', () => {
  test('any split of a stream frames the same lines', () => {
    fc.assert(
      fc.property(
        fc.array(line, { maxLength: 12 }),
        fc.array(fc.nat(), { maxLength: 10 }),
        (lines, points) => {
          const text = lines.map((entry) => `${entry}\n`).join('')
          const whole = run([text], 6)
          const split = run(cut(text, points), 6)
          expect(split.lines).toEqual(whole.lines)
          expect(split.overflows).toBe(whole.overflows)
        },
      ),
    )
  })

  test('the lines are the non-blank ones, without a trailing \\r, and long ones are dropped', () => {
    fc.assert(
      fc.property(fc.array(line, { maxLength: 12 }), (lines) => {
        const text = lines.map((entry) => `${entry}\n`).join('')
        const expected = lines
          .filter((entry) => entry.length <= 6)
          .map((entry) => (entry.endsWith('\r') ? entry.slice(0, -1) : entry))
          .filter((entry) => entry.trim().length > 0)
        expect(run([text], 6).lines).toEqual(expected)
        expect(run([text], 6).overflows).toBe(lines.filter((entry) => entry.length > 6).length)
      }),
    )
  })

  test('an unfinished line waits in the buffer', () => {
    const framed = frame(EMPTY_BUFFER, '{"a":1}\n{"b"')
    expect(framed.lines).toEqual(['{"a":1}'])
    expect(framed.buffer.text).toBe('{"b"')
    expect(frame(framed.buffer, ':2}\n').lines).toEqual(['{"b":2}'])
  })

  test('a runaway line is dropped up to its newline, the next one kept', () => {
    const result = run(['aaaa', 'aaaa', 'aa\nok\n'], 5)
    expect(result.lines).toEqual(['ok'])
    expect(result.overflows).toBe(1)
    expect(result.buffer.skipping).toBe(false)
  })
})
