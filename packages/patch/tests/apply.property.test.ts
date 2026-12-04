/**
 * The patch's properties (S11): for any two texts, the diff `createPatch` makes between them
 * parses, applies forward to the old text giving the new one, and in reverse to the new text
 * giving the old one; with CRLF line ends too, and after lines were added above every hunk (the
 * offset search).
 */
import { describe, expect, test } from 'bun:test'
import * as fc from 'fast-check'

import { applyForward, applyReverse } from '../src/apply.ts'
import { parsePatch } from '../src/parse.ts'
import { createPatch } from '../src/create.ts'

const lineDiff = (path: string, before: string, after: string) =>
  createPatch(path, before, after).patch

const text = fc
  .record({
    lines: fc.array(fc.constantFrom('a', 'b', 'c', '', ' x', '-y', '+z', '\\'), { maxLength: 24 }),
    eol: fc.boolean(),
  })
  .map(({ lines, eol }) => (lines.length === 0 ? '' : lines.join('\n') + (eol ? '\n' : '')))

const crlf = (value: string) => value.replaceAll('\n', '\r\n')

function only(diff: string) {
  const files = parsePatch(diff)
  expect(files.length).toBe(diff.length === 0 ? 0 : 1)
  return files[0]
}

describe('apply', () => {
  test('forward(old) = new and reverse(new) = old', () => {
    fc.assert(
      fc.property(text, text, (before, after) => {
        const file = only(lineDiff('src/x.ts', before, after))
        if (!file) {
          expect(before).toBe(after)
          return
        }
        expect(applyForward(before, file)).toBe(after)
        expect(applyReverse(after, file)).toBe(before)
      }),
      { numRuns: 400 },
    )
  })

  test('the counts are the lines added and removed', () => {
    fc.assert(
      fc.property(text, text, (before, after) => {
        const file = only(lineDiff('x', before, after))
        if (!file) return
        const lines = file.hunks.flatMap((hunk) => hunk.lines)
        expect(file.added).toBe(lines.filter((line) => line.old === null).length)
        expect(file.removed).toBe(lines.filter((line) => line.new === null).length)
      }),
    )
  })

  test('CRLF texts apply and stay CRLF', () => {
    fc.assert(
      fc.property(text, text, (before, after) => {
        const file = only(lineDiff('x', before, after))
        if (!file || !before.includes('\n')) return
        const forward = applyForward(crlf(before), file)
        if (after.includes('\n') || after.length === 0) expect(forward).toBe(crlf(after))
      }),
    )
  })

  test('a hunk is found when lines were added above it', () => {
    fc.assert(
      fc.property(text, text, fc.integer({ min: 1, max: 20 }), (before, after, moved) => {
        const file = only(lineDiff('x', before, after))
        if (!file || before.length === 0 || after.length === 0) return
        const head = 'moved\n'.repeat(moved)
        expect(applyForward(head + before, file)).toBe(head + after)
      }),
    )
  })
})
