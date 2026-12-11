/**
 * The keys of a terminal's find: the system's on a Mac, and elsewhere ones that leave Ctrl-F to the
 * program in the terminal.
 */
import { describe, expect, test } from 'bun:test'

import type { FindPress } from '../src/terminals/find-keys.ts'
import { findKeyOf } from '../src/terminals/find-keys.ts'

const press = (code: string, held: Partial<Omit<FindPress, 'code'>> = {}): FindPress => ({
  code,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...held,
})

describe('a terminal find on a Mac', () => {
  test('⌘F opens it, ⌘G and ⇧⌘G step through it', () => {
    expect(findKeyOf(press('KeyF', { metaKey: true }), true)).toBe('open')
    expect(findKeyOf(press('KeyG', { metaKey: true }), true)).toBe('next')
    expect(findKeyOf(press('KeyG', { metaKey: true, shiftKey: true }), true)).toBe('previous')
  })

  test('Ctrl-F and ⌥⌘F stay with the program', () => {
    expect(findKeyOf(press('KeyF', { ctrlKey: true }), true)).toBeNull()
    expect(findKeyOf(press('KeyF', { metaKey: true, altKey: true }), true)).toBeNull()
    expect(findKeyOf(press('KeyF'), true)).toBeNull()
  })
})

describe('a terminal find elsewhere', () => {
  test('Ctrl-Shift-F opens it, F3 and Shift-F3 step through it', () => {
    expect(findKeyOf(press('KeyF', { ctrlKey: true, shiftKey: true }), false)).toBe('open')
    expect(findKeyOf(press('F3'), false)).toBe('next')
    expect(findKeyOf(press('F3', { shiftKey: true }), false)).toBe('previous')
  })

  test('Ctrl-F is the shell’s', () => {
    expect(findKeyOf(press('KeyF', { ctrlKey: true }), false)).toBeNull()
    expect(findKeyOf(press('KeyG', { ctrlKey: true }), false)).toBeNull()
  })
})
