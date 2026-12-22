/**
 * A server the phone just made opens at once (`app/phone-sheets.tsx`): the page starts again on
 * it, from the first screen with no address yet and from a window that stands on another machine.
 */
import { afterEach, expect, test } from 'bun:test'

import { onThisPhone } from '../app/phone-sheets.tsx'
import type { Reaches } from '../app/phone-reach.ts'
import { machineLocation } from '../src/host/machine-location.ts'

const real = globalThis.location
afterEach(() => {
  Object.defineProperty(globalThis, 'location', { value: real, configurable: true, writable: true })
})

/** An address without its fragment. */
const bare = (url: string) => url.replace(/#.*$/, '')

/** A page at `href`, as a browser moves it: an address that differs in its fragment alone is
 *  only shown, any other loads the page. */
function pageAt(href: string) {
  const page = { href, loads: 0 }
  const value = {
    get href() {
      return page.href
    },
    assign: (to: string | URL) => {
      if (bare(`${to}`) !== bare(page.href)) page.loads += 1
      page.href = `${to}`
    },
    reload: () => void (page.loads += 1),
  }
  Object.defineProperty(globalThis, 'location', { value, configurable: true, writable: true })
  return page
}

const MACHINES = [
  { id: 'account:m1', name: 'Studio', root: '' },
  { id: 'phone:s2', name: 'This phone', root: '/root' },
]

/** The machine the page at `href` opens on. */
const openedAt = (href: string): string => {
  const storage = new Map<string, string>()
  const at = {
    href,
    storage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: storage.set.bind(storage),
    },
    replace: () => undefined,
    go: () => undefined,
    mint: () => 'p1',
  }
  return machineLocation(MACHINES, at).machine.id
}

test.each([
  'http://tauri.localhost/',
  'http://tauri.localhost/#/machines/account:m1/projects/p1/chats/c1',
])('a server made from %s is the machine the page starts again on', (from) => {
  const page = pageAt(from)
  onThisPhone({ servers: {} } as Reaches, null).ready('s2')
  expect(page.loads).toBeGreaterThan(0)
  expect(openedAt(page.href)).toBe('phone:s2')
})
