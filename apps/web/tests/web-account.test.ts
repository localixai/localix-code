/**
 * The Web's account in a tab, over a fake session service (the server's `docs/SESSION.md`): a
 * browser that signed in before is signed in again with nothing shown, but never after the person
 * signed out; a sign-out the service did not answer keeps the session, and the flag with it.
 */
import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'

import { Window } from 'happy-dom'

import type { AccountConfig } from '../src/host/account-config.ts'
import type { GateView } from '../src/host/account-gate.ts'
import type { PageAccount } from '../src/host/page-account.ts'
import { webAccount } from '../src/host/web-account.ts'
import type { FakeService } from './support/session-service.ts'
import { fakeService } from './support/session-service.ts'

const CONFIG: AccountConfig = {
  issuer: 'http://localhost:8787',
  relay: 'http://localhost:8787/relay',
  clientId: 'localix-web',
  ways: ['github'],
  page: 'http://localhost:8787/code',
}
const KNOWN = 'localix.web.known'
const GLOBALS = ['window', 'document', 'location', 'history', 'localStorage', 'sessionStorage']

let page: Window
let service: FakeService
let went: string[]
const saved = new Map<string, unknown>()

beforeEach(() => {
  page = new Window({ url: 'http://127.0.0.1:5312/code/' })
  service = fakeService(() => Promise.resolve([]))
  went = []
  for (const name of [...GLOBALS, 'fetch']) saved.set(name, Reflect.get(globalThis, name))
  for (const name of GLOBALS) Reflect.set(globalThis, name, Reflect.get(page, name))
  Reflect.set(globalThis, 'fetch', service.fetch)
  spyOn(page.location, 'assign').mockImplementation((url: string | URL) => {
    went.push(String(url))
  })
})

afterEach(async () => {
  for (const [name, value] of saved) Reflect.set(globalThis, name, value)
  await page.happyDOM.close()
})

/** Whether the gate's pass settled: open, or the ways in. */
const settles = (view: GateView) => view.at === 'open' || view.at === 'sign_in'

/** The page loaded: its account once the gate's first pass settled where it stands. */
async function load(): Promise<PageAccount> {
  const account = webAccount(CONFIG, () => undefined, 'Localix Code at the test')
  if (!settles(account.gate.view()))
    await new Promise<void>((done) => {
      const stop = account.gate.subscribe((view) => {
        if (!settles(view)) return
        stop()
        done()
      })
    })
  return account
}

test('a load after Sign Out shows the ways in: no sign-in with nothing shown', async () => {
  page.localStorage.setItem(KNOWN, '1')
  service.signedIn = true
  const first = await load()
  expect(first.gate.view()).toEqual({ at: 'open' })
  await first.signOut()
  expect(page.localStorage.getItem(KNOWN)).toBeNull()
  page.sessionStorage.clear()
  const again = await load()
  expect(again.gate.view()).toEqual({ at: 'sign_in', ways: ['github'], refused: null })
  expect(went).toEqual([])
})

test('a browser signed in before, with no session now, signs in quietly once', async () => {
  page.localStorage.setItem(KNOWN, '1')
  const left = new Promise<void>((done) =>
    spyOn(page.location, 'assign').mockImplementation((url: string | URL) => {
      went.push(String(url))
      done()
    }),
  )
  webAccount(CONFIG, () => undefined, 'Localix Code at the test')
  await left
  expect(new URL(went[0] ?? '', 'http://127.0.0.1:5312').searchParams.get('quiet')).toBe('1')
})

test('a sign-out the service does not answer keeps the session and the flag', async () => {
  page.localStorage.setItem(KNOWN, '1')
  service.signedIn = true
  const account = await load()
  service.next.set('/signout', [{ status: 503, body: { error: 'unavailable' } }])
  await account.signOut()
  expect(account.gate.view().at).toBe('stopped')
  expect(page.localStorage.getItem(KNOWN)).toBe('1')
  expect(service.signedIn).toBe(true)
})

test('the page expects to be signed in where it signed in before, or is back from signing in', async () => {
  // Never signed in here: the ways in are its first frame.
  expect(webAccount(CONFIG, () => undefined, 'a').expected).toBe(false)
  page.localStorage.setItem(KNOWN, '1')
  expect(webAccount(CONFIG, () => undefined, 'b').expected).toBe(true)
  page.localStorage.clear()
  page.sessionStorage.clear()
  // A tab that left to sign in is back: the window's skeleton, not the ways in again. The flag is
  // the tab's, read once as the page starts.
  const leaving = await load()
  await leaving.gate.start('github')
  expect(went.length).toBeGreaterThan(0)
  expect(webAccount(CONFIG, () => undefined, 'c').expected).toBe(true)
  expect(webAccount(CONFIG, () => undefined, 'd').expected).toBe(false)
})
