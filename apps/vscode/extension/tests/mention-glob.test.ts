/**
 * The `@` mention search: the fuzzy glob for what was typed (any case, letters in order, folder
 * parts, glob characters dropped) and the fuzzy match.
 */
import { describe, expect, test } from 'bun:test'

import { fuzzyMatches, mentionGlob } from '../src/mentions/mention-glob.ts'

describe('mentionGlob', () => {
  test('nothing typed is every file', () => {
    expect(mentionGlob('')).toBe('**/*')
    expect(mentionGlob(' / ')).toBe('**/*')
  })

  test('each letter in order, any case', () => {
    expect(mentionGlob('ma')).toBe('**/*[mM]*[aA]*')
    expect(mentionGlob('a1')).toBe('**/*[aA]*1*')
  })

  test('folder parts are joined at any depth', () => {
    expect(mentionGlob('src/ma')).toBe('**/*[sS]*[rR]*[cC]*/**/*[mM]*[aA]*')
  })

  test('glob characters are dropped', () => {
    expect(mentionGlob('*{a,b}[c]?!')).toBe('**/*[aA]*[bB]*[cC]*')
  })
})

describe('fuzzyMatches', () => {
  test('letters in order, any case', () => {
    expect(fuzzyMatches('mts', '/src/Main.ts')).toBe(true)
    expect(fuzzyMatches('stm', '/src/main.ts')).toBe(false)
    expect(fuzzyMatches('', '/anything')).toBe(true)
  })
})
