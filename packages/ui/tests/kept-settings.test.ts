/**
 * The settings kept under keys of their own (the terminals' font, the shortcuts' chords, the Git
 * list's mode) go through the one preferences owner: each stays under the key it always had, so a
 * person's choice survives, and a change written by another window reaches this one.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { Window } from 'happy-dom'

import { gitListMode } from '../src/git/editing.ts'
import { followOtherWindows } from '../src/lib/preferences.ts'
import { FONT, keepFont, keptFont, watchFont } from '../src/terminals/terminal-pad.ts'
import { bindings, bindKey, followBindings, resetKeys } from '../src/workspace/shortcuts.ts'

// Only the store and the page's events are this file's: the page is not made the globals, so the
// files run after it keep their own system.
const page = new Window()
Object.assign(globalThis, { localStorage: page.localStorage })
followOtherWindows(page as unknown as EventTarget)
afterAll(async () => {
  await page.happyDOM.close()
})
afterEach(() => {
  keepFont(FONT.first)
  resetKeys()
  gitListMode.write(false)
})

/** Another window writes `key` in the shared store; this one hears it as the page's `storage`. */
function writtenElsewhere(key: string, value: string): void {
  page.localStorage.setItem(key, value)
  page.dispatchEvent(new page.StorageEvent('storage', { key }))
}

test('each setting stays under the key it was always kept by', () => {
  keepFont(16)
  bindKey('search', 'cmd+shift+o')
  gitListMode.write(true)
  expect(page.localStorage.getItem('lx-term-font')).toBe('16')
  expect(JSON.parse(page.localStorage.getItem('lx-shortcuts') ?? '{}')).toEqual({
    search: 'cmd+shift+o',
  })
  expect(page.localStorage.getItem('localix.git.list')).toBe('1')
})

test("a terminal font set in another window reaches this one's terminals", () => {
  const told: number[] = []
  const stop = watchFont(() => told.push(keptFont()))
  writtenElsewhere('lx-term-font', '18')
  expect(keptFont()).toBe(18)
  expect(told).toEqual([18])
  stop()
})

test('a chord bound in another window reaches this one', () => {
  let told = 0
  const stop = followBindings(() => (told += 1))
  writtenElsewhere('lx-shortcuts', JSON.stringify({ search: 'cmd+shift+y' }))
  expect(bindings().search).toBe('cmd+shift+y')
  expect(told).toBe(1)
  stop()
})

test('the Git list mode chosen in another window reaches this one', () => {
  writtenElsewhere('localix.git.list', '1')
  expect(gitListMode.read()).toBe(true)
})
