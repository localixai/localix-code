/**
 * A chord's words where an action is offered (a tooltip, a placeholder, a start row): written out
 * for a keyboard, and none at all on a touch screen, which has no keys to press. A new chat is a
 * work session wherever it is offered, in the key table's one wording.
 */
import { afterEach, expect, test } from 'bun:test'

import { chordWords, keyWords, NEW_WORK_SESSION } from '../src/workspace/keys.ts'

const real = globalThis.matchMedia

/** The screen's main pointer: a finger (`coarse`) or a mouse. */
function pointer(coarse: boolean): void {
  globalThis.matchMedia = ((query: string) => ({
    matches: coarse && query.includes('coarse'),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof matchMedia
}

afterEach(() => {
  globalThis.matchMedia = real
})

test('a keyboard reads the chord; a touch screen is offered none', () => {
  pointer(false)
  expect(chordWords('cmd+enter')).not.toBe('')
  expect(keyWords('search')).not.toBe('')
  pointer(true)
  expect(chordWords('cmd+enter')).toBe('')
  expect(keyWords('search')).toBe('')
})

test('a new chat is offered as a work session', () => {
  expect(NEW_WORK_SESSION).toBe('New Work Session')
})
