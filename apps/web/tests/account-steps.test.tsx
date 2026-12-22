/**
 * The host's window that could not be made (`app/account-steps.tsx`): the screen says so with Try
 * Again, and the reason is written in the page's log, where a report of it can be traced; with the
 * account open and with the sign-in put off.
 */
import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'

import { Window } from 'happy-dom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { SignInFirst } from '../app/account-steps.tsx'
import type { PageAccount } from '../src/host/page-account.ts'
import { signInLater } from '../src/host/sign-in-later.ts'

const GLOBALS = [
  'window',
  'document',
  'location',
  'navigator',
  'localStorage',
  'HTMLElement',
  'Element',
  'Node',
  'matchMedia',
  'getComputedStyle',
  'requestAnimationFrame',
  'cancelAnimationFrame',
]

let page: Window
let root: Root
let host: HTMLElement
const saved = new Map<string, unknown>()

beforeEach(() => {
  page = new Window({ url: 'http://tauri.localhost/' })
  for (const name of GLOBALS) {
    saved.set(name, Reflect.get(globalThis, name))
    const value: unknown = Reflect.get(page, name)
    const own = typeof value === 'function' && /^[a-z]/.test(name) ? value.bind(page) : value
    Object.defineProperty(globalThis, name, { value: own, configurable: true, writable: true })
  }
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true)
  host = page.document.createElement('div') as unknown as HTMLElement
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  for (const [name, value] of saved)
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
  await page.happyDOM.close()
})

/** The account as the screen reads it: open, or not signed in. */
function accountAt(at: 'open' | 'sign_in'): PageAccount {
  const view = at === 'open' ? { at } : { at, ways: [], refused: null }
  const opened = at === 'open' ? { session: {}, computers: [] } : null
  return {
    gate: { view: () => view },
    config: { ways: [] },
    expected: false,
    asked: () => false,
    asks: () => 0,
    opened: () => opened,
    signOut: () => Promise.resolve(),
    subscribe: () => () => undefined,
  } as unknown as PageAccount
}

const broken = () => Promise.reject(new Error('the socket at /tmp/x is gone'))

test.each([
  { when: 'with the account open', at: 'open', off: false },
  { when: 'with the sign-in put off', at: 'sign_in', off: true },
] as const)(
  'a window that could not be made $when says so, its reason in the log',
  async ({ at, off }) => {
    const account = accountAt(at)
    const kept = signInLater(localStorage)
    if (off) kept.choose()
    const later = { kept, window: broken }
    const written: string[] = []
    const log = spyOn(console, 'error').mockImplementation((text) => void written.push(`${text}`))
    try {
      await act(async () =>
        root.render(<SignInFirst account={account} open={broken} self="this Mac" later={later} />),
      )
    } finally {
      log.mockRestore()
    }
    expect(host.textContent).toContain('This window could not open. Try again.')
    expect(written.filter((line) => line.includes('the socket at /tmp/x is gone'))).toHaveLength(1)
  },
)
