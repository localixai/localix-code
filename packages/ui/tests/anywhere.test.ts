/**
 * The key that works in any app: only a host that takes it from the system lists it, it is told the
 * chord now and at each change of it alone, and a chord the system refuses is said to the person
 * who chose it, never at the start.
 */
import { afterEach, expect, test } from 'bun:test'

import { dismissToast, toastNow } from '../src/toast/store.ts'
import { hostKeys, takeAnywhereKeys } from '../src/workspace/anywhere.ts'
import { keyLabel, onMac } from '../src/workspace/keys.ts'
import { bindKey, resetKeys } from '../src/workspace/shortcuts.ts'

const listed = () => hostKeys().some((key) => key.id === 'new-anywhere')

let stop = () => {}
afterEach(() => {
  stop()
  resetKeys()
  dismissToast(toastNow()?.id ?? -1)
})

test('a browser lists no key of any app; a host that takes it does', () => {
  expect(listed()).toBe(false)
  stop = takeAnywhereKeys(() => Promise.resolve())
  expect(listed()).toBe(true)
  stop()
  expect(listed()).toBe(false)
})

test('the host is told the chord now, and again only as that chord changes', () => {
  const told: (string | null)[] = []
  stop = takeAnywhereKeys((keys) => Promise.resolve(told.push(keys)))
  bindKey('search', 'cmd+shift+p')
  bindKey('new-anywhere', 'alt+cmd+l')
  bindKey('new-anywhere', null)
  expect(told).toEqual(['ctrl+alt+cmd+n', 'alt+cmd+l', null])
})

test('a chord another app holds is said once chosen, and not as the app starts', async () => {
  stop = takeAnywhereKeys(() => Promise.reject(new Error('taken')))
  await Promise.resolve()
  await Promise.resolve()
  expect(toastNow()).toBeNull()
  bindKey('new-anywhere', 'alt+cmd+l')
  await Promise.resolve()
  await Promise.resolve()
  expect(toastNow()?.text).toBe(`${keyLabel('alt+cmd+l', onMac())} is taken`)
})
