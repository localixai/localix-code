/**
 * A written path's file and lines, in each form an answer writes them, and text that names none.
 */
import { describe, expect, test } from 'bun:test'

import { parseLink } from '../src/parse-link.ts'

describe('parseLink', () => {
  test('a bare path has no lines', () => {
    expect(parseLink('src/a.ts')).toEqual({ path: 'src/a.ts', lines: null })
  })

  test('line, line and column, a span, and the hash forms', () => {
    expect(parseLink('./a.ts:12')).toEqual({ path: './a.ts', lines: { start: 12, end: 12 } })
    expect(parseLink('a.ts:12:4')).toEqual({ path: 'a.ts', lines: { start: 12, end: 12 } })
    expect(parseLink('a.ts:3-9')).toEqual({ path: 'a.ts', lines: { start: 3, end: 9 } })
    expect(parseLink('a.ts#L3-L9')).toEqual({ path: 'a.ts', lines: { start: 3, end: 9 } })
    expect(parseLink('a.ts#L7')).toEqual({ path: 'a.ts', lines: { start: 7, end: 7 } })
  })

  test('quotes and trailing punctuation are not part of the path', () => {
    expect(parseLink('`src/a.ts`.')).toEqual({ path: 'src/a.ts', lines: null })
  })

  test('URLs, text with spaces and nothing are no path', () => {
    expect(parseLink('https://x.dev/a.ts')).toBeNull()
    expect(parseLink('two words')).toBeNull()
    expect(parseLink('  ')).toBeNull()
  })

  test('a backwards span is one line', () => {
    expect(parseLink('a.ts:9-3')).toEqual({ path: 'a.ts', lines: { start: 9, end: 9 } })
  })
})
