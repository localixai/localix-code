/**
 * The window of one machine, as every host builds it: its tabs and layout under the window's own
 * keys, the page's own account acts kept from the machine, the host held among the page's
 * machines where the window hears the network, and the version it says being the app's own.
 */
import { afterEach, expect, test } from 'bun:test'

import type { Scope } from '@localix-code/transport-relay'

import type { Intent } from '@localix-code/contracts'

import { NO_PLACE } from '@localix-code/contracts'
import { pageOf, stopRoute } from '@localix-code/ui'
import { EMPTY_STATE } from '@localix-code/view'

import { probesOf } from '../app/this-computer-side.ts'
import manifest from '../package.json' with { type: 'json' }
import { keptPlace } from '../src/host/kept-place.ts'
import { APP_VERSION, machineWindow } from '../src/host/machine-window.ts'
import type { MachineWindowDeps } from '../src/host/machine-window.ts'
import { Machines } from '../src/host/machines.ts'
import { setDevicePages } from '../src/host/platform/device-pages.ts'
import type { PageProbes } from '../src/host/platform/port.ts'
import type { MachineClient } from '../src/host/relay-host.ts'
import { memoryPort } from '../src/host/window-route.ts'
import { fakeDaemon } from './support/daemon.ts'
import { fakePages } from './support/pages.ts'

Object.assign(globalThis, {
  requestAnimationFrame: (run: () => void) => (run(), null),
  document: { title: '' },
})

afterEach(() => stopRoute())

/** The place an address named as the page opened: `chat` in front. */
const named = (chat: string | null) => ({
  first: { ...NO_PLACE, machine: 'm1', chat: chat as never },
  named: true,
  port: memoryPort(),
})

const SCOPE: Scope = ['https://issuer.test', 'ann', 'wss://relay.test', 'localix-web']

/** A machine that is never reached: the window is built and waits. */
const never = () => new Promise<never>(() => undefined)

function storage() {
  const read: string[] = []
  const kept = new Map<string, string>()
  return {
    read,
    keeping: {
      getItem: (key: string) => (read.push(key), kept.get(key) ?? null),
      setItem: (key: string, value: string) => void kept.set(key, value),
    },
  }
}

function deps(over: Partial<MachineWindowDeps> = {}): MachineWindowDeps {
  return {
    at: { id: 'm1', name: 'Shop', folder: '/w/shop', kept: 'k', closed: false },
    connect: never,
    acts: null,
    ...over,
  }
}

test('the app says the version its package.json carries', () => {
  expect(APP_VERSION).toBe(manifest.version)
  expect(APP_VERSION).not.toBe('0.0.0')
})

test('tabs and layout are kept under the window’s own keys, the first window’s as they were', () => {
  const second = storage()
  machineWindow(deps({ storage: second.keeping, place: { name: 'w2', carry: null } }))
  expect(second.read).toContain('k.docs./w/shop@w2')
  expect(second.read).toContain('k.layout./w/shop@w2')
  const first = storage()
  machineWindow(deps({ storage: first.keeping }))
  expect(first.read).toContain('k.docs./w/shop')
  expect(first.read).toContain('k.layout./w/shop')
})

test('the window keeps where it stands for the next start’s first frame, and a chat carried in', () => {
  const kept = storage()
  kept.keeping.setItem('k.layout./w/shop', JSON.stringify({ side: 340 }))
  const window = machineWindow(deps({ storage: kept.keeping }))
  expect(keptPlace(kept.keeping)).toEqual({ machine: 'Shop', project: 'shop', side: 340 })
  expect(window.store.snapshot().route).toEqual({ kind: 'home' })
  const none = storage()
  const at = { id: 'm1', name: 'Shop', folder: '/w', kept: 'k', closed: true }
  const opened = machineWindow(deps({ storage: none.keeping, at, route: named('s7') }))
  expect(keptPlace(none.keeping)).toEqual({ machine: 'Shop', project: null })
  expect(none.read).toContain('k.docs')
  expect(none.read).not.toContain('k.docs./w')
  const { route } = opened.store.snapshot()
  expect(route.kind === 'session' && String(route.session)).toBe('s7')
})

test('the page’s own account acts go to its account, never to the machine', () => {
  const heard: string[] = []
  const acts = {
    ask: () => void heard.push('ask'),
    leave: () => void heard.push('leave'),
    signOut: () => (heard.push('signOut'), Promise.resolve()),
  }
  const window = machineWindow(deps({ storage: storage().keeping, acts }))
  const signOut: Intent = { type: 'account.signout' }
  window.act(signOut)
  expect(heard).toEqual(['signOut'])
})

test('a window that hears the network is held among the page’s machines', () => {
  const machines = new Machines()
  const window = machineWindow(
    deps({ storage: storage().keeping, hub: { machines, scope: SCOPE } }),
  )
  const again = machines.host(SCOPE, 'm1', () => ({}) as MachineClient)
  expect(again).toBe(window.host)
})

test("every machine's window has the device's pages, wherever it was opened from", () => {
  // Pages are the device's, not a machine's: the phone's own server, an account's machine
  // through the relay and the Mac's own localixd all open them in the same in-app browser.
  const pages = { live: () => [] } as unknown as NonNullable<Parameters<typeof setDevicePages>[0]>
  expect(machineWindow(deps({ storage: storage().keeping })).pages).toBeNull()
  setDevicePages(pages)
  try {
    expect(machineWindow(deps({ storage: storage().keeping })).pages).toBe(pages)
  } finally {
    setDevicePages(null)
  }
})

/** What an agent's `open` of a web page comes to, asked by the window's localixd, its window drawn
 *  as the page draws it (a new page tab starts its page). */
async function openedBy(over: Partial<MachineWindowDeps>) {
  const { pages, opened } = fakePages()
  const probes: PageProbes = {
    call: async (_page, name) =>
      name === 'snapshot'
        ? { epoch: '1', url: 'http://localhost:3000/', title: 'Shop', outline: '', elements: [] }
        : { navigating: false },
    told: () => [],
    shoot: () => Promise.reject(new Error('no picture')),
    stop: () => undefined,
  }
  setDevicePages(pages)
  try {
    const daemon = fakeDaemon(() => undefined)
    const { connect } = daemon
    const window = machineWindow(deps({ storage: storage().keeping, connect, probes, ...over }))
    window.docs.subscribe(() => {
      for (const work of window.docs.every())
        for (const doc of work.docs) {
          const page = pageOf(doc)
          if (page !== null && !pages.live().includes(page.id)) pages.open(page.id, page.url)
        }
    })
    while (!daemon.called.includes('session/list')) await Bun.sleep(0)
    const answer = await daemon.ask('mcp/message', {
      serverId: 'window/c1',
      requestId: 'r1',
      method: 'tools/call',
      params: { name: 'window', arguments: { action: 'open', url: 'http://localhost:3000' } },
    })
    return { opened: opened.map((page) => page.split(' ')[1]), said: JSON.stringify(answer) }
  } finally {
    setDevicePages(null)
  }
}

test("another machine's agents have no hands in this device's pages", async () => {
  const { opened, said } = await openedBy({})
  expect(opened).toEqual([])
  expect(said).toContain('The internal browser requires the Localix Code desktop app')
})

test("a window's agents have hands in the pages where its machine is this computer", () => {
  const pageProbes = {} as PageProbes
  expect(probesOf({ pageProbes }, 'this-mac')).toEqual({ probes: pageProbes, hands: true })
  expect(probesOf({ pageProbes }, 'ab'.repeat(16))).toEqual({ probes: pageProbes })
  expect(probesOf({ pageProbes: null }, 'this-mac')).toEqual({})
})

test("this computer's own agents work its pages", async () => {
  const { opened, said } = await openedBy({ hands: true })
  expect(opened).toEqual(['http://localhost:3000'])
  expect(said).toContain('Opened http://localhost:3000')
})

/** The chat a window shows in front; null for a new chat. */
function sessionOf(window: ReturnType<typeof machineWindow>): string | null {
  const { route } = window.store.snapshot()
  return route.kind === 'session' ? String(route.session) : null
}

test('the chat a window showed comes back with it after a reload, on its project and window', () => {
  const page = storage()
  const shown = machineWindow(deps({ storage: page.keeping }))
  shown.store.host.navigate({ kind: 'session', session: 's9' as never })
  // The same window of the same project, opened again: the chat is in front, the machine told.
  const again = machineWindow(deps({ storage: page.keeping }))
  expect(sessionOf(again)).toBe('s9')
  // Another project, and another window of the same project, keep their own.
  const other = { id: 'm1', name: 'Shop', folder: '/w/till', kept: 'k', closed: false }
  expect(sessionOf(machineWindow(deps({ storage: page.keeping, at: other })))).toBeNull()
  const second = { name: 'w2', carry: null }
  expect(sessionOf(machineWindow(deps({ storage: page.keeping, place: second })))).toBeNull()
  // The place the address names wins over the one kept; going home is kept too.
  expect(sessionOf(machineWindow(deps({ storage: page.keeping, route: named('s4') })))).toBe('s4')
  expect(sessionOf(machineWindow(deps({ storage: page.keeping, route: named(null) })))).toBeNull()
  machineWindow(deps({ storage: page.keeping })).store.host.navigate({ kind: 'home' })
  expect(sessionOf(machineWindow(deps({ storage: page.keeping })))).toBeNull()
})

test('a kept chat that does not read is no chat, never a failure', () => {
  const page = storage()
  page.keeping.setItem('k.route./w/shop', '{"kind":"session","session":7}')
  expect(machineWindow(deps({ storage: page.keeping })).store.snapshot().route).toEqual({
    kind: 'home',
  })
  page.keeping.setItem('k.route./w/shop', 'not json')
  expect(machineWindow(deps({ storage: page.keeping })).store.snapshot().route).toEqual({
    kind: 'home',
  })
})

test('a kept chat the machine no longer lists gives way to a new chat once the list is whole', () => {
  const page = storage()
  page.keeping.setItem('k.route./w/shop', JSON.stringify({ kind: 'session', session: 'gone' }))
  const window = machineWindow(deps({ storage: page.keeping }))
  const listed = (listing: 'partial' | 'complete') =>
    window.store.receive({
      type: 'ops',
      ops: [{ op: 'snapshot', state: { ...EMPTY_STATE, sessions: [], listing } }],
    })
  // While the list is in part, the chat may be in the rest: it stays in front.
  listed('partial')
  expect(window.store.snapshot().route.kind).toBe('session')
  listed('complete')
  expect(window.store.snapshot().route).toEqual({ kind: 'home' })
  expect(page.keeping.getItem('k.route./w/shop')).toBe('{"kind":"home"}')
})
