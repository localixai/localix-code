//! The comparison preserves source text and both sides' original line numbers.
import { expect, test } from 'bun:test'
import { changedText, patch } from './diff-lines'

test('unified Git ranges split context, replacements and additions without exposing headers', () => {
  const { hunks, noNewline } = patch([
    'diff --git a/x b/x', '--- a/x', '+++ b/x',
    '@@ -8,2 +10,3 @@ item', ' same', '----literal', '++++literal ', '+',
    '\\ No newline at end of file', '@@ -20,0 +24 @@', '+another',
  ].join('\n'))
  expect(hunks.map(({ before, after }) => [before, after])).toEqual([[8, 10], [20, 24]])
  expect(hunks[0].rows).toEqual([
    { before: { number: 8, text: 'same' }, after: { number: 10, text: 'same' } },
    { before: { number: 9, text: '---literal' }, after: { number: 11, text: '+++literal ' }, changed: true },
    { before: undefined, after: { number: 12, text: '' }, changed: true },
  ])
  expect(noNewline).toBe(true)
  expect(patch('Binary files a/x and b/x differ\n').binary).toBe(true)
  expect(changedText('const name = "🍎";', 'const name = "🍌";')).toEqual(['const name = "', '🍎', '";'])
})
