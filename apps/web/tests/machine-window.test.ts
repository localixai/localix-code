/**
 * The window of one machine, as every host builds it: its tabs and layout under the window's own
 * keys, the page's own account acts kept from the machine, the host held among the page's
 * machines where the window hears the network, and the version it says being the app's own.
 */
import { expect, test } from 'bun:test'

import type { PageClient } from '@localix-code/runtime'
import type { Scope } from '@localix-code/transport-relay'

import type { Intent } from '@localix-code/contracts'

import manifest from '../package.json' with { type: 'json' }
import { keptPlace } from '../src/host/kept-place.ts'
import { APP_VERSION, machineWindow } from '../src/host/machine-window.ts'
import type { MachineWindowDeps } from '../src/host/machine-window.ts'
import { Machines } from '../src/host/machines.ts'
import { setDevicePages } from '../src/host/platform/device-pages.ts'

Object.assign(globalThis, {
  requestAnimationFrame: (run: () => void) => (run(), null),
  document: { title: '' },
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
    signOut: () => undefined,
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
  const at = { id: 'm1', name: 'Shop', folder: '/w', kept: 'k', closed: true, chat: 's7' }
  const opened = machineWindow(deps({ storage: none.keeping, at }))
  expect(keptPlace(none.keeping)).toEqual({ machine: 'Shop', project: null })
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
  const again = machines.host(SCOPE, 'm1', () => ({}) as PageClient)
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
