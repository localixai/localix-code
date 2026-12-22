/**
 * Whose account the app's window follows (`this-computer-window.tsx`): this Mac's own localixd is
 * signed in to the app's account in the person's browser, as they sign the app in; another
 * computer of the account shown in the window begins no sign-in and opens nothing here.
 */
import { afterEach, beforeEach, expect, test } from 'bun:test'

import { Window } from 'happy-dom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { thisComputerWindow } from '../app/this-computer-window.tsx'
import type { PageAccount } from '../src/host/page-account.ts'
import { browserPlatform } from '../src/host/platform/browser.ts'
import type { Platform } from '../src/host/platform/port.ts'
import type { FakeDaemon } from './support/daemon.ts'
import { fakeDaemon } from './support/daemon.ts'

const OTHER = 'ab'.repeat(16)
const LOGIN = 'https://id.example.test/login'
const SINCE = '2026-01-01T00:00:00Z'
const MACHINES = [{ device: OTHER, name: 'Server', hostname: 's', version: '0.1.2', since: SINCE }]

/** Lets the window do what follows an answer, `count` turns of the event loop. */
async function turns(count = 20): Promise<void> {
  for (let turn = 0; turn < count; turn += 1) await act(async () => Bun.sleep(0))
}

let page: Window
let root: Root
const saved = new Map<string, unknown>()

const GLOBALS = [
  'window',
  'document',
  'location',
  'history',
  'navigator',
  'localStorage',
  'sessionStorage',
  'Element',
  'HTMLElement',
  'Node',
  'MutationObserver',
  'ResizeObserver',
  'IntersectionObserver',
  'matchMedia',
  'getComputedStyle',
  'requestAnimationFrame',
  'cancelAnimationFrame',
]

beforeEach(() => {
  page = new Window({ url: 'http://tauri.localhost/' })
  for (const name of GLOBALS) {
    saved.set(name, Reflect.get(globalThis, name))
    const value: unknown = Reflect.get(page, name)
    const own = typeof value === 'function' && /^[a-z]/.test(name) ? value.bind(page) : value
    Object.defineProperty(globalThis, name, { value: own, configurable: true, writable: true })
  }
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true)
  page.localStorage.setItem('localix.mac.machines', JSON.stringify({ machines: MACHINES }))
  const host = page.document.createElement('div')
  page.document.body.append(host)
  root = createRoot(host as unknown as HTMLElement)
})

afterEach(async () => {
  await act(async () => root.unmount())
  // The window's connection ends and what waited on it is told, on the page it was drawn in.
  await turns()
  for (const [name, value] of saved)
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
  await page.happyDOM.close()
})

/** A localixd signed out of its account, whose sign-in page is `LOGIN`. */
const signedOut = () =>
  fakeDaemon((method) => {
    if (method === '_ai.localix/auth/status') return { state: 'signedOut' }
    if (method === '_ai.localix/auth/begin')
      return { attemptId: 'c1'.repeat(16), url: LOGIN, expiresAt: '2030-01-01T00:00:00Z' }
    if (method === '_ai.localix/machines/list') return { machines: MACHINES }
    return undefined
  })

const signed = {
  asked: () => true,
  view: () => ({ email: 'ana@example.com' }),
} as unknown as PageAccount

/** The app's window opened on `machine`, until its localixd said where its sign-in stands. */
async function opened(machine: string, daemons: { mine: FakeDaemon; other: FakeDaemon }) {
  page.location.hash = `#/machines/${machine}`
  const pages: string[] = []
  const platform: Platform = {
    ...browserPlatform,
    links: { open: async (url: string) => void pages.push(url) } as unknown as Platform['links'],
  }
  const window = await thisComputerWindow(platform, {
    machine: {
      connect: daemons.mine.connect,
      home: () => Promise.resolve('/Users/ana'),
      other: () => daemons.other.connect(),
    },
    signed,
  })
  await act(async () => root.render(window))
  const shown = machine === OTHER ? daemons.other : daemons.mine
  const said = () => shown.called.includes('_ai.localix/auth/status')
  for (let turn = 0; turn < 200 && !said(); turn += 1) await turns(1)
  expect(said()).toBe(true)
  // Its answer is read, and what follows it is done, in the turns after.
  await turns()
  return { pages, called: shown.called }
}

test("this Mac's localixd, signed out, is signed in in the person's browser, once", async () => {
  const { pages, called } = await opened('this-mac', { mine: signedOut(), other: signedOut() })
  expect(called.filter((method) => method === '_ai.localix/auth/begin')).toHaveLength(1)
  expect(pages).toEqual([LOGIN])
})

test('another computer the window shows begins no sign-in and opens nothing here', async () => {
  const { pages, called } = await opened(OTHER, { mine: signedOut(), other: signedOut() })
  expect(called).not.toContain('_ai.localix/auth/begin')
  expect(pages).toEqual([])
})
