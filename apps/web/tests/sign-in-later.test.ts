/**
 * Sign-in put off (TERM-162): Not Now is remembered in the host's own storage, so the next start
 * opens the window at once; a sign-in kept (or under way) is never put off by it; asking to sign
 * in from the window forgets it.
 */
import { expect, test } from 'bun:test'

import { putOff, signInLater } from '../src/host/sign-in-later.ts'

/** A storage of the host's own, as `localStorage` is. */
function storage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const kept = new Map<string, string>()
  return {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => void kept.set(key, value),
    removeItem: (key) => void kept.delete(key),
  }
}

test('Not Now is remembered across starts, and forgotten when the person asks to sign in', () => {
  const kept = storage()
  expect(signInLater(kept).chosen()).toBe(false)
  signInLater(kept).choose()
  expect(signInLater(kept).chosen()).toBe(true)
  signInLater(kept).forget()
  expect(signInLater(kept).chosen()).toBe(false)
})

test('the window opens without the account only when put off and nothing is kept or asked', () => {
  const later = signInLater(storage())
  expect(putOff(later, { expected: false, asked: false })).toBe(false)
  later.choose()
  expect(putOff(later, { expected: false, asked: false })).toBe(true)
  // A session kept, or a sign-in's answer coming back: the account goes first.
  expect(putOff(later, { expected: true, asked: false })).toBe(false)
  expect(putOff(later, { expected: false, asked: true })).toBe(false)
})
