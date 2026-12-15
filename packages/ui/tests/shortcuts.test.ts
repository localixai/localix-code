/**
 * The person's own shortcuts: a press recorded as a chord (modifiers in the order ⌃⌥⇧⌘, a row
 * of places as `digit`, a bare key refused), chords that share a press, the person's chord over
 * the table's and a removed one matching nothing, the search by keys, and the workspace's keys
 * standing aside while Settings records.
 */
import { afterEach, describe, expect, test } from 'bun:test'

import { keyFound } from '../src/home/key-search.ts'
import { recordHint } from '../src/home/key-recorder.ts'
import type { Pressed, WorkspaceKey } from '../src/workspace/key-table.ts'
import { onMac, sameChord, WORKSPACE_KEYS } from '../src/workspace/key-table.ts'
import { keyCaps, keyOf, keyWords } from '../src/workspace/keys.ts'
import {
  bindings,
  bindKey,
  chordOf,
  clashes,
  moveKey,
  resetKey,
  resetKeys,
  setRecording,
} from '../src/workspace/shortcuts.ts'
import { actOnKey } from '../src/workspace/use-workspace-keys.ts'

const press = (code: string, mods: Partial<Omit<Pressed, 'code'>> = {}): Pressed => ({
  code,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
})

const shortcut = (id: string): WorkspaceKey => {
  const found = WORKSPACE_KEYS.find((key) => key.id === id)
  if (found === undefined) throw new Error(`no shortcut ${id}`)
  return found
}

afterEach(() => {
  resetKeys()
  setRecording(false)
})

describe('a press recorded as a chord', () => {
  test('modifiers in the order ⌃⌥⇧⌘, then the key by its place', () => {
    const all = { metaKey: true, ctrlKey: true, altKey: true, shiftKey: true }
    expect(chordOf(press('KeyD', all), true, false)).toBe('ctrl+alt+shift+cmd+d')
    expect(chordOf(press('Comma', { metaKey: true }), true, false)).toBe('cmd+,')
    expect(chordOf(press('ArrowUp', { altKey: true }), true, false)).toBe('alt+up')
  })

  test('a bare key or Shift alone is no chord, and says what it lacks', () => {
    expect(chordOf(press('KeyK'), true, false)).toBeNull()
    expect(chordOf(press('KeyK', { shiftKey: true }), true, false)).toBeNull()
    const hint = recordHint({ ...press('KeyK'), key: 'k', type: 'keydown' }, true, false)
    expect(hint).toEqual({ text: 'K: add ⌘, ⌃ or ⌥', short: true })
  })

  test('a row of places records any digit as the row, and nothing else', () => {
    expect(chordOf(press('Digit4', { metaKey: true }), true, true)).toBe('cmd+digit')
    expect(chordOf(press('KeyA', { metaKey: true }), true, true)).toBeNull()
    expect(keyCaps('cmd+digit', true)).toEqual(['⌘', '1…8'])
  })

  test('off a Mac, Ctrl is the chord’s ⌘ and the system key is no part', () => {
    expect(chordOf(press('KeyD', { ctrlKey: true }), false, false)).toBe('cmd+d')
    expect(chordOf(press('KeyD', { metaKey: true }), false, false)).toBeNull()
    expect(keyCaps('ctrl+shift+cmd+d', false)).toEqual(['Ctrl', 'Alt', 'Shift', 'D'])
  })
})

test('chords that share a press, a digit row standing for each of 1 to 8', () => {
  expect(sameChord('cmd+digit', 'cmd+3', true)).toBe(true)
  expect(sameChord('cmd+digit', 'cmd+9', true)).toBe(false)
  expect(sameChord('shift+cmd+t', 'cmd+shift+t', true)).toBe(true)
  expect(sameChord('ctrl+cmd+p', 'alt+cmd+p', false)).toBe(true)
  expect(clashes('settings', 'cmd+p', bindings(), true).map((key) => key.id)).toEqual(['search'])
})

describe('the person’s chord over the table’s', () => {
  test('a changed chord is matched, and the old one no longer', () => {
    bindKey('search', 'cmd+shift+o')
    expect(keyOf(press('KeyO', { metaKey: true, shiftKey: true }), true)).toEqual({ id: 'search' })
    expect(keyOf(press('KeyP', { metaKey: true }), true)).toBeNull()
    // Said in the words of the system the test runs on: a Mac's glyphs, elsewhere Ctrl's.
    expect(keyWords('search')).toBe(onMac() ? '⇧⌘O' : 'Ctrl+Shift+O')
  })

  test('a removed shortcut matches nothing, and a reset brings the table’s back', () => {
    bindKey('settings', null)
    expect(keyOf(press('Comma', { metaKey: true }), true)).toBeNull()
    resetKey('settings')
    expect(keyOf(press('Comma', { metaKey: true }), true)).toEqual({ id: 'settings' })
  })

  test('a chord moved from its owner leaves the owner with none', () => {
    moveKey('settings', 'cmd+p', 'search')
    expect(bindings().search).toBeNull()
    expect(keyOf(press('KeyP', { metaKey: true }), true)).toEqual({ id: 'settings' })
  })

  test('the new shortcuts have their default chords', () => {
    expect(keyOf(press('KeyO', { metaKey: true }), true)).toEqual({ id: 'open-folder' })
    expect(keyOf(press('KeyW', { metaKey: true, ctrlKey: true }), true)).toEqual({
      id: 'close-project',
    })
    expect(keyOf(press('KeyS', { metaKey: true, ctrlKey: true }), true)).toEqual({ id: 'sidebar' })
  })
})

/** Whether a search finds a shortcut at its table's chord. */
const found = (query: string, id: string, mac = true) => {
  const key = shortcut(id)
  return keyFound(query, { key, keys: key.keys, written: '' }, mac)
}

test('a search by keys finds the chords that hold them', () => {
  expect(found('cmd p', 'search')).toBe(true)
  expect(found('cmd p', 'switch-project')).toBe(true)
  expect(found('cmd p', 'new-terminal')).toBe(false)
  expect(found('cmd+3', 'tab-place')).toBe(true)
  expect(found('option n', 'new-work-session')).toBe(true)
  expect(found('ctrl p', 'search', false)).toBe(true)
  expect(found('sidebar', 'sidebar')).toBe(true)
})

test('while Settings records, the workspace’s keys do nothing', () => {
  let searched = 0
  let stopped = 0
  const event = {
    ...press('KeyP', { metaKey: true }),
    preventDefault: () => (stopped += 1),
    stopPropagation: () => undefined,
  }
  const acts = { search: () => (searched += 1) }
  setRecording(true)
  actOnKey(event, true, acts)
  expect([searched, stopped]).toEqual([0, 0])
  setRecording(false)
  actOnKey(event, true, acts)
  expect([searched, stopped]).toEqual([1, 1])
})

test('an act with nothing to do here lets its key go on (⌘F over a file is the editor’s)', () => {
  let stopped = 0
  const event = {
    ...press('KeyF', { metaKey: true }),
    preventDefault: () => (stopped += 1),
    stopPropagation: () => undefined,
  }
  actOnKey(event, true, { 'find-text': () => false })
  expect(stopped).toBe(0)
  actOnKey(event, true, { 'find-text': () => undefined })
  expect(stopped).toBe(1)
})
