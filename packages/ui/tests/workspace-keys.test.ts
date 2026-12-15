/**
 * The workspace's keys: the default chords, matched by the key's place (`code`), so a Russian or
 * any other layout presses them as an English one does; ⌘ is Ctrl off a Mac.
 */
import { describe, expect, test } from 'bun:test'

import type { Pressed } from '../src/workspace/keys.ts'
import { keyOf, WORKSPACE_KEYS } from '../src/workspace/keys.ts'

const press = (code: string, mods: Partial<Omit<Pressed, 'code'>> = {}): Pressed => ({
  code,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
})

describe('on a Mac', () => {
  test('each chord of the table is its own key', () => {
    expect(keyOf(press('KeyP', { metaKey: true }), true)).toEqual({ id: 'search' })
    expect(keyOf(press('KeyA', { metaKey: true, shiftKey: true }), true)).toEqual({
      id: 'find-tab',
    })
    expect(keyOf(press('KeyN', { metaKey: true, altKey: true }), true)).toEqual({
      id: 'new-work-session',
    })
    expect(keyOf(press('Backquote', { ctrlKey: true }), true)).toEqual({ id: 'show-terminal' })
    expect(keyOf(press('KeyT', { metaKey: true, altKey: true }), true)).toEqual({
      id: 'new-terminal',
    })
    expect(keyOf(press('KeyP', { metaKey: true, ctrlKey: true }), true)).toEqual({
      id: 'switch-project',
    })
    expect(keyOf(press('BracketRight', { metaKey: true, shiftKey: true }), true)).toEqual({
      id: 'tab-next',
    })
  })

  test('⌘1…8 show a tab by its place, ⌘9 the last', () => {
    expect(keyOf(press('Digit1', { metaKey: true }), true)).toEqual({ id: 'tab-place', place: 0 })
    expect(keyOf(press('Digit8', { metaKey: true }), true)).toEqual({ id: 'tab-place', place: 7 })
    expect(keyOf(press('Digit9', { metaKey: true }), true)).toEqual({ id: 'tab-last' })
  })

  test('a modifier more or less is another key, and none of ours', () => {
    expect(keyOf(press('KeyP', { metaKey: true, shiftKey: true }), true)).toBeNull()
    expect(keyOf(press('KeyP', { ctrlKey: true }), true)).toBeNull()
    expect(keyOf(press('KeyP'), true)).toBeNull()
    expect(keyOf(press('Digit1', { metaKey: true, altKey: true }), true)).toBeNull()
  })
})

describe('off a Mac', () => {
  test('⌘ is Ctrl and ⌃ is Alt', () => {
    expect(keyOf(press('KeyP', { ctrlKey: true }), false)).toEqual({ id: 'search' })
    expect(keyOf(press('KeyP', { ctrlKey: true, altKey: true }), false)).toEqual({
      id: 'switch-project',
    })
    expect(keyOf(press('Backquote', { altKey: true }), false)).toEqual({ id: 'show-terminal' })
    expect(keyOf(press('KeyT', { ctrlKey: true, altKey: true }), false)).toEqual({
      id: 'new-terminal',
    })
    expect(keyOf(press('KeyP', { metaKey: true }), false)).toBeNull()
  })
})

test('no two keys share a chord', () => {
  // A key with no chord of its own (Move Pane to New Tab, New Chat Pane) is a menu item alone.
  const chords = WORKSPACE_KEYS.map((key) => key.keys).filter((keys) => keys !== null)
  expect(new Set(chords).size).toBe(chords.length)
})
