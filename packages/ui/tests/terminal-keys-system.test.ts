/**
 * The chords the system's own menus answer on a Mac (Enter Full Screen, Hide, Hide Others,
 * Minimize, Quit, the next window) are never typed into a terminal: they reach the window's
 * menu. Every other chord, ⌘ ones included, still goes to the program.
 */
import { expect, test } from 'bun:test'

import { systemOwns } from '../src/controls/terminal-keys.ts'

const press = (
  code: string,
  mods: Partial<Record<'meta' | 'ctrl' | 'alt' | 'shift', boolean>>,
) => ({
  code,
  meta: false,
  ctrl: false,
  alt: false,
  shift: false,
  ...mods,
})

test("the system's menu chords are left to the window's menu on a Mac", () => {
  expect(systemOwns(press('KeyF', { meta: true, ctrl: true }), true)).toBe(true)
  expect(systemOwns(press('KeyQ', { meta: true }), true)).toBe(true)
  expect(systemOwns(press('KeyH', { meta: true }), true)).toBe(true)
  expect(systemOwns(press('KeyH', { meta: true, alt: true }), true)).toBe(true)
  expect(systemOwns(press('KeyM', { meta: true }), true)).toBe(true)
  expect(systemOwns(press('Backquote', { meta: true }), true)).toBe(true)
})

test('every other chord still reaches the terminal, and nothing is kept off a Mac', () => {
  expect(systemOwns(press('KeyF', { ctrl: true }), true)).toBe(false)
  expect(systemOwns(press('KeyF', { meta: true }), true)).toBe(false)
  expect(systemOwns(press('KeyK', { meta: true }), true)).toBe(false)
  expect(systemOwns(press('KeyQ', { ctrl: true }), true)).toBe(false)
  expect(systemOwns(press('KeyF', { meta: true, ctrl: true }), false)).toBe(false)
})
