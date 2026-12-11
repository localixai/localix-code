//! The comparison keeps each side's numbers, posts exact blocks, folds long unchanged runs and marks only changed words.
import { expect, test } from 'bun:test'
import { blockMessage, fold, parse } from './diff-lines'
import { words } from './diff-words'
import { sure } from '../test-page'

/** The first block of `patch`. */
const first = (patch: string[]) => sure(parse(patch.join('\n')).blocks[0], 'its first block')

test('a patch with CRLF ends reads into numbered lines with no header or range left', () => {
  const { lines, blocks } = parse(
    [
      'diff --git a/x b/x',
      '--- a/x',
      '+++ b/x',
      '@@ -8,3 +10,4 @@ item',
      ' same',
      '----literal',
      '++++literal ',
      '+',
      ' last',
      '\\ No newline at end of file',
      '',
    ].join('\r\n'),
  )
  expect(lines).toEqual([
    { kind: ' ', old: 8, new: 10, text: 'same' },
    { kind: '-', old: 9, new: 0, text: '---literal' },
    { kind: '+', old: 0, new: 11, text: '+++literal ' },
    { kind: '+', old: 0, new: 12, text: '' },
    { kind: ' ', old: 10, new: 13, text: 'last', noEol: true },
  ])
  expect(blocks.map(blockMessage)).toEqual([
    {
      oldStart: 9,
      oldLines: 1,
      newStart: 11,
      newLines: 2,
      lines: ['----literal', '++++literal ', '+'],
    },
  ])
  expect(lines.some((line) => line.text.includes('@@') || line.text.includes('diff --git'))).toBe(
    false,
  )
  expect(parse('Binary files a/x and b/x differ\n').binary).toBe(true)
})

test('a block of only added or only removed lines names the line before it, as zero-context ranges do', () => {
  const added = first(['@@ -1,2 +1,3 @@', ' a', '+b', ' c'])
  expect(blockMessage(added)).toEqual({
    oldStart: 1,
    oldLines: 0,
    newStart: 2,
    newLines: 1,
    lines: ['+b'],
  })
  const removed = first(['@@ -1,3 +1,2 @@', ' a', '-b', ' c'])
  expect(blockMessage(removed)).toEqual({
    oldStart: 2,
    oldLines: 1,
    newStart: 1,
    newLines: 0,
    lines: ['-b'],
  })
  const top = first(['@@ -0,0 +1,2 @@', '+x', '+y'])
  expect(blockMessage(top)).toEqual({
    oldStart: 0,
    oldLines: 0,
    newStart: 1,
    newLines: 2,
    lines: ['+x', '+y'],
  })
  const tail = first(['@@ -1,2 +1,2 @@', ' a', '-b', '\\ No newline at end of file', '+b'])
  expect(tail.lines).toEqual(['-b', '\\ No newline at end of file', '+b'])
})

test('unchanged runs longer than eight lines fold to three lines of context on each side of a change', () => {
  const same = (from: number, count: number) =>
    Array.from({ length: count }, (_, at) => ` line ${from + at}`)
  const patch = [
    '@@ -1,40 +1,40 @@',
    ...same(1, 12),
    '-old',
    '+new',
    ...same(14, 20),
    '-x',
    '+y',
    ...same(35, 6),
  ].join('\n')
  const { lines, gaps } = parse(patch)
  const parts = fold(lines, gaps, new Set())
  expect(parts.map((part) => (part.type === 'fold' ? [part.from, part.to] : part.type))).toEqual([
    [0, 9],
    'lines',
    [17, 31],
    'lines',
  ])
  expect(parts[1]).toEqual({ type: 'lines', from: 9, to: 17 })
  // The trailing run of six is short: it shows whole. An opened fold stays open by its first line.
  const opened = fold(lines, gaps, new Set([sure(lines[17], 'line 18').old]))
  expect(opened.filter((part) => part.type === 'fold')).toEqual([
    { type: 'fold', from: 0, to: 9, key: 1 },
  ])
  // A file with no change folds nothing.
  expect(
    fold(parse(['@@ -1,20 +1,20 @@', ...same(1, 20)].join('\n')).lines, new Set(), new Set()),
  ).toEqual([{ type: 'lines', from: 0, to: 20 }])
})

test('only the words that differ are marked, and a pair that shares nothing is tinted whole', () => {
  const before = 'const total = price * count;',
    after = 'const total = cost * count + tax;'
  const [left, right] = sure(words(before, after), 'the words that differ')
  expect(left.map(([from, to]) => before.slice(from, to))).toEqual(['price'])
  expect(right.map(([from, to]) => after.slice(from, to))).toEqual(['cost', ' + tax'])
  expect(words('alpha beta gamma', 'zeta theta iota')).toBeNull()
  expect(words('same', 'same')).toEqual([[], []])
  const [, fruit] = sure(words('const name = "🍎";', 'const name = "🍌";'), 'the fruit')
  expect(fruit.map(([from, to]) => 'const name = "🍌";'.slice(from, to))).toEqual(['🍌'])
  // Too long to compare at once: tinted whole rather than slow.
  const long = (seed: number) =>
    Array.from({ length: 600 }, (_, at) => `w${(at * seed) % 997}`).join(' ')
  expect(words(long(7), long(13))).toBeNull()
})
