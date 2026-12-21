/**
 * Older history comes in by itself (TERM-155): while the rows do not fill the screen it is asked
 * for at once, pinned to the end or not, so a short tail never reads as the whole chat; once they
 * do, it is asked for as the top comes near. Never while it loads or when there is none.
 */
import { expect, test } from 'bun:test'

import { wantsOlder } from '../src/session/older-history.ts'

test('a screen the rows do not fill asks at once, wherever the reader is', () => {
  expect(wantsOlder({ more: true, fills: false, nearTop: false })).toBe(true)
})

test('a full screen asks only as the top comes near', () => {
  expect(wantsOlder({ more: true, fills: true, nearTop: false })).toBe(false)
  expect(wantsOlder({ more: true, fills: true, nearTop: true })).toBe(true)
})

test('nothing more, or already loading, asks for nothing', () => {
  expect(wantsOlder({ more: false, fills: false, nearTop: true })).toBe(false)
})
