/**
 * The outline's diff (`diffLines`) is a longest common subsequence's: its kept and gone lines are
 * the old outline, its kept and new lines the new one, and it keeps as many lines as any common
 * subsequence can.
 */
import { describe, expect, test } from 'bun:test'
import * as fc from 'fast-check'

import { diffLines } from '../src/hands/changes.ts'

/** The longest common subsequence's length, by the plain table. */
function common(a: readonly string[], b: readonly string[]): number {
  const row = Array.from({ length: b.length + 1 }, () => 0)
  for (const x of a) {
    let diagonal = 0
    for (let j = 0; j < b.length; j++) {
      const above = row[j + 1] ?? 0
      row[j + 1] = x === b[j] ? diagonal + 1 : Math.max(above, row[j] ?? 0)
      diagonal = above
    }
  }
  return row[b.length] ?? 0
}

// Few distinct lines, so pages share and repeat many of them, as outlines do.
const outline = fc.array(fc.constantFrom('- a', '- b', '- c', '- text "0"', ''), { maxLength: 30 })

describe('diffLines', () => {
  test('applied to the old outline it gives the new one, and back', () => {
    fc.assert(
      fc.property(outline, outline, (old, next) => {
        const lines = diffLines(old, next) ?? []
        expect(lines.filter((line) => line.mark !== '+').map((line) => line.text)).toEqual(old)
        expect(lines.filter((line) => line.mark !== '-').map((line) => line.text)).toEqual(next)
      }),
    )
  })

  test('keeps a longest common subsequence', () => {
    fc.assert(
      fc.property(outline, outline, (old, next) => {
        const kept = (diffLines(old, next) ?? []).filter((line) => line.mark === ' ')
        expect(kept).toHaveLength(common(old, next))
      }),
    )
  })
})
