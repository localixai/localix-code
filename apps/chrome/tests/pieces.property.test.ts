/**
 * The pieces an ACP line crosses Chrome's native messaging in (localixd's
 * `localixd_transport::native`): a line cut into pieces and joined again is the same line, every
 * piece holds at most the bytes it may, cut on a character's edge, and what is no piece or no
 * hello is refused, not guessed at.
 */
import { describe, expect, test } from 'bun:test'
import * as fc from 'fast-check'

import { joiner, piecesOf, readHello, readPiece } from '../src/native/pieces.ts'

const bytes = (text: string): number => new TextEncoder().encode(text).length

/** The texts of `line`'s pieces, a character at a time: each goes with the ones before it while
 *  they fit. */
function cuts(line: string, most: number): string[] {
  const texts = ['']
  for (const character of line) {
    const last = texts.at(-1) ?? ''
    if (bytes(last) + bytes(character) > most) texts.push(character)
    else texts[texts.length - 1] = last + character
  }
  return texts
}

describe('piecesOf and joiner', () => {
  test('a line cut into pieces joins into the same line, each piece in its bound', () => {
    fc.assert(
      fc.property(
        fc.string({ unit: 'grapheme', maxLength: 400 }),
        fc.integer({ min: 4, max: 64 }),
        (line, most) => {
          const pieces = piecesOf(line, most)
          for (const piece of pieces) expect(bytes(piece.text)).toBeLessThanOrEqual(most)
          expect(pieces.at(-1)?.more).toBe(false)
          expect(pieces.slice(0, -1).every((piece) => piece.more)).toBe(true)
          const join = joiner(1 << 20)
          const lines = pieces.map((piece) => join(piece))
          expect(lines.slice(0, -1).every((done) => done === null)).toBe(true)
          expect(lines.at(-1)).toBe(line)
        },
      ),
    )
  })

  test('each piece holds every character that fits, half of a pair counted as one', () => {
    const line = fc.oneof(
      fc.string({ unit: 'binary', maxLength: 200 }),
      fc.array(fc.constantFrom('a', 'я', '✓', '😀', '\ud83d', '\ude00')).map((all) => all.join('')),
    )
    fc.assert(
      fc.property(line, fc.integer({ min: 4, max: 64 }), (text, most) => {
        expect(piecesOf(text, most).map((piece) => piece.text)).toEqual(cuts(text, most))
      }),
    )
  })

  test('an empty line is one piece', () => {
    expect(piecesOf('', 8)).toEqual([{ text: '', more: false }])
  })

  test('a character is never cut in two', () => {
    const pieces = piecesOf('ab😀cd', 4)
    expect(pieces.map((piece) => piece.text)).toEqual(['ab', '😀', 'cd'])
  })

  test('a line past its bound is refused', () => {
    const join = joiner(4)
    expect(join({ text: 'abc', more: true })).toBeNull()
    expect(() => join({ text: 'de', more: false })).toThrow()
  })
})

describe('readPiece', () => {
  test('takes a piece', () => {
    expect(readPiece({ text: 'a', more: true })).toEqual({ text: 'a', more: true })
  })

  test('refuses what is no piece', () => {
    for (const message of [
      null,
      'a',
      { text: 1, more: false },
      { text: 'a' },
      { text: 'a', more: false, x: 1 },
    ])
      expect(readPiece(message)).toBeNull()
  })
})

describe('readHello', () => {
  test('takes the home, the chats folder and the version', () => {
    const hello = { home: '/Users/me', chats: '/Users/me/.localix/chrome', version: '0.7.0' }
    expect(readHello({ hello })).toEqual(hello)
  })

  test('refuses what is no hello', () => {
    for (const message of [
      null,
      { text: 'a', more: false },
      { hello: { home: '', chats: '/a/c', version: '1' } },
      { hello: { home: '/a', chats: '/a/c' } },
      // A localixd that names no chats folder would give the browser the person's home.
      { hello: { home: '/a', version: '1' } },
    ])
      expect(readHello(message)).toBeNull()
  })
})
