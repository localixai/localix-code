/**
 * Where the keys a phone's keyboard lacks show: under a running terminal on the screen always, in a
 * workspace's pane only where the main pointer is a finger, and never under one that ended.
 */
import { expect, test } from 'bun:test'

import { keysShown } from '../src/terminals/terminal-view.tsx'

test('a running terminal on the screen has its keys', () => {
  expect(keysShown(true, 'screen', false)).toBe(true)
  expect(keysShown(true, 'screen', true)).toBe(true)
})

test('in a pane the keys show only under a finger', () => {
  expect(keysShown(true, 'pane', true)).toBe(true)
  expect(keysShown(true, 'pane', false)).toBe(false)
})

test('a terminal that ended has no keys', () => {
  expect(keysShown(false, 'screen', true)).toBe(false)
  expect(keysShown(false, 'pane', true)).toBe(false)
})
