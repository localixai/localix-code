/** The `@` mention search's fuzzy match: any case, letters in order, glob characters dropped. */
import { describe, expect, test } from 'bun:test'
import { fuzzyMatches } from '../src/index.ts'

describe('fuzzyMatches', () => {
  test('letters in order, any case', () => {
    expect(fuzzyMatches('mts', '/src/Main.ts')).toBe(true)
    expect(fuzzyMatches('stm', '/src/main.ts')).toBe(false)
    expect(fuzzyMatches('', '/anything')).toBe(true)
    expect(fuzzyMatches('*{m,t}[s]?!', '/src/main.ts')).toBe(true)
  })
})
