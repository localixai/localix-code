/**
 * A patch made from two texts: the counts of lines added and taken away, one hunk holding the
 * whole file when asked, nothing for the same text, and the shortest script past a long run of
 * lines in common; past `MOST_EDITS` differences, the old text out whole and the new one in.
 */
import { describe, expect, test } from 'bun:test'

import { applyForward } from '../src/apply.ts'
import { createPatch, MOST_EDITS } from '../src/create.ts'
import { parsePatch } from '../src/parse.ts'

describe('createPatch', () => {
  test('counts what it adds and takes away, and makes nothing of the same text', () => {
    const made = createPatch('src/a.ts', 'one\ntwo\nthree\n', 'one\n2\nthree\nfour\n')
    expect([made.added, made.removed]).toEqual([2, 1])
    expect(createPatch('src/a.ts', 'same\n', 'same\n')).toEqual({ patch: '', added: 0, removed: 0 })
  })

  test('the whole file in one hunk, every line as context', () => {
    const before = Array.from({ length: 40 }, (_, at) => `line ${at}`).join('\n') + '\n'
    const after = before.replace('line 20', 'line twenty')
    const { patch } = createPatch('a.txt', before, after, Infinity)
    expect(patch.match(/^@@ /gm)).toHaveLength(1)
    expect(patch).toContain('@@ -1,40 +1,40 @@')
    expect(applyForward(before, parsePatch(patch)[0] ?? fail())).toBe(after)
  })

  test('each hunk says where it starts in both texts, whatever came before it', () => {
    const lines = Array.from({ length: 40 }, (_, at) => `line ${at + 1}`)
    const after = lines.flatMap((line, at) =>
      at === 4 ? [] : at === 19 ? [line, 'new', 'newer'] : at === 39 ? ['last'] : [line],
    )
    const made = createPatch('a.txt', lines.join('\n') + '\n', after.join('\n'))
    expect(made.patch.match(/^@@ .*$/gm)).toEqual([
      '@@ -2,7 +2,6 @@',
      '@@ -18,6 +17,8 @@',
      '@@ -37,4 +38,4 @@',
    ])
    expect([made.added, made.removed]).toEqual([3, 2])
  })

  test('a change between long runs in common is that change alone', () => {
    const common = Array.from({ length: 2000 }, (_, at) => `same ${at}`).join('\n')
    const made = createPatch('a.txt', `${common}\nold\n${common}\n`, `${common}\nnew\n${common}\n`)
    expect([made.added, made.removed]).toEqual([1, 1])
  })

  test('past the most differences the old text goes out whole and the new one comes in', () => {
    const before = Array.from({ length: MOST_EDITS + 10 }, (_, at) => `a${at}`).join('\n') + '\n'
    const after = Array.from({ length: MOST_EDITS + 10 }, (_, at) => `b${at}`).join('\n') + '\n'
    const made = createPatch('a.txt', before, after)
    expect([made.added, made.removed]).toEqual([MOST_EDITS + 10, MOST_EDITS + 10])
    expect(applyForward(before, parsePatch(made.patch)[0] ?? fail())).toBe(after)
  })
})

function fail(): never {
  throw new Error('no file in the patch')
}
