/** A harness without a mark gets its initials on the model picker's rail and chip. */
import { expect, test } from 'bun:test'

import { monogram } from '../src/lib/monogram.ts'

test('a harness without a mark is drawn with its initials', () => {
  expect(monogram('OpenCode')).toBe('O')
  expect(monogram('Gemini CLI')).toBe('GC')
  expect(monogram('claude-code')).toBe('CC')
  expect(monogram('  ')).toBe('?')
})
