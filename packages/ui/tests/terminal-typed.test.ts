/**
 * A phone's own keyboard as a terminal hears it: each edit of the hidden field read as keys. A
 * word typed or corrected, a Backspace past the start, a new line, and a key typed while the key
 * bar holds Control are what a person does on a phone, and each must reach the program as the
 * keys a physical keyboard would have sent.
 */
import { describe, expect, test } from 'bun:test'

import { GUARD, heldKey, NONE_HELD, typedBetween } from '../src/terminals/typed.ts'

const ctrl = { ctrl: true, alt: false }

describe('a phone keyboard’s edits as terminal keys', () => {
  test('a word typed is its text', () => {
    expect(typedBetween(GUARD, `${GUARD}ls -la`, NONE_HELD)).toEqual([
      { type: 'text', text: 'ls -la' },
    ])
  })

  test('a word the keyboard corrects is taken back and typed again', () => {
    expect(typedBetween(`${GUARD}teh`, `${GUARD}the `, NONE_HELD)).toEqual([
      { type: 'key', code: 'Backspace', text: null, mods: expect.anything(), optionMeta: false },
      { type: 'key', code: 'Backspace', text: null, mods: expect.anything(), optionMeta: false },
      { type: 'text', text: 'he ' },
    ])
  })

  test('a Backspace with nothing typed takes the guard away, and is still a Backspace', () => {
    const keys = typedBetween(GUARD, GUARD.slice(1), NONE_HELD)
    expect(keys.map((key) => (key.type === 'key' ? key.code : key.type))).toEqual(['Backspace'])
  })

  test('a new line is Enter, between what comes before and after it', () => {
    const keys = typedBetween(GUARD, `${GUARD}make\n`, NONE_HELD)
    expect(keys).toEqual([
      { type: 'text', text: 'make' },
      { type: 'key', code: 'Enter', text: '\r', mods: expect.anything(), optionMeta: false },
    ])
  })

  test('with Control held, the first key typed is Control and that key; the rest is text', () => {
    expect(typedBetween(GUARD, `${GUARD}cd`, ctrl)).toEqual([
      {
        type: 'key',
        code: 'KeyC',
        text: 'c',
        mods: { shift: false, ctrl: true, alt: false, meta: false },
        optionMeta: false,
      },
      { type: 'text', text: 'd' },
    ])
  })

  test('a letter, a digit, a space or a sign with Control held is the key it stands on', () => {
    const places = ['C', '7', ' ', '['].map((char) => heldKey(char, ctrl))
    expect(places.map((key) => (key.type === 'key' ? key.code : key.type))).toEqual([
      'KeyC',
      'Digit7',
      'Space',
      'BracketLeft',
    ])
  })

  test('a character with no place on the keyboard is typed as it is, even with Control held', () => {
    expect(typedBetween(GUARD, `${GUARD}é`, ctrl)).toEqual([{ type: 'text', text: 'é' }])
  })
})

test('a letter typed before the guard would take the line back: the caret stays at the end', () => {
  // What the field read when a tap's focus left the caret at its start (the bug this guards).
  expect(
    typedBetween(GUARD, `l${GUARD}`, NONE_HELD).filter((key) => key.type === 'key'),
  ).toHaveLength(2)
  // At the end, the same letter is the letter alone.
  expect(typedBetween(GUARD, `${GUARD}l`, NONE_HELD)).toEqual([{ type: 'text', text: 'l' }])
})
