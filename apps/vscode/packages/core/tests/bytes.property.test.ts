/**
 * Terminal output's bytes (S11): base64 read back as the bytes it encodes, and any text cut into
 * chunks at any byte and sent as base64 one by one reads back as that text, a character cut
 * between two chunks joined again. Checked against the runtime's own encoders.
 */
import { describe, expect, test } from 'bun:test'

import * as fc from 'fast-check'

import { decodeOutput, fromBase64, utf8 } from '../src/bytes.ts'

const encode = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64')

describe('terminal output bytes', () => {
  test('base64 reads back as the bytes it encodes', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 64 }), (bytes) => {
        expect(fromBase64(encode(bytes))).toEqual([...bytes])
      }),
    )
  })

  test('text cut into chunks at any byte reads back whole', () => {
    const cut = fc.array(fc.nat(), { maxLength: 6 })
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 40 }), cut, (text, cuts) => {
        const bytes = new TextEncoder().encode(text)
        const ends = [...new Set(cuts.map((at) => at % (bytes.length + 1)))].toSorted(
          (a, b) => a - b,
        )
        const bounds = [0, ...ends, bytes.length]
        let carry: number[] = []
        let out = ''
        for (let index = 1; index < bounds.length; index += 1) {
          const piece = bytes.slice(bounds[index - 1] ?? 0, bounds[index] ?? 0)
          const read = decodeOutput(encode(piece), carry)
          out += read.text
          carry = read.rest
        }
        expect(carry).toEqual([])
        expect(out).toBe(text)
      }),
    )
  })

  test('bytes that are no UTF-8 read as the replacement character, as the runtime reads them', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 32 }), (bytes) => {
        const { text, rest } = utf8([...bytes, 0x41])
        expect(rest).toEqual([])
        expect(text).toBe(new TextDecoder().decode(new Uint8Array([...bytes, 0x41])))
      }),
    )
  })

  test('text that is not base64 is shown as it came', () => {
    expect(decodeOutput('a.ts\n', [])).toEqual({ text: 'a.ts\n', rest: [] })
  })
})
