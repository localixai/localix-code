/**
 * The Web's window and its route (`src/host/window-route.ts`): the place the address names at
 * start opens (its chat in front, Settings over it), a window whose address names no place opens
 * on the chat it showed last, a tab carried in goes in front; a chat the person picks writes the
 * address in place and takes Settings off; Back and Forward bring the chat an entry names; a chat
 * named that the machine no longer has gives way to a new chat, the address corrected. A window
 * with no machine holds Settings in the history too.
 */
import { afterEach, expect, test } from 'bun:test'

import type { Route, WindowRoute } from '@localix-code/contracts'
import { NO_PLACE } from '@localix-code/contracts'
import type { RoutePort } from '@localix-code/ui'
import { createPageStore, goTo, routeNow, stopRoute } from '@localix-code/ui'
import { EMPTY_STATE } from '@localix-code/view'

import { openBareRoute, openWindowRoute } from '../src/host/window-route.ts'

Object.assign(globalThis, { requestAnimationFrame: (run: () => void) => (run(), null) })
afterEach(() => stopRoute())

const HERE: WindowRoute = { ...NO_PLACE, machine: 'm1', project: 'p1' }
const chat = (id: string) => id as WindowRoute['chat']
const session = (id: string): Route => ({ kind: 'session', session: chat(id) as never })

/** A tab: its entries' addresses, the one stood on, and Back or Forward arriving. */
function tab() {
  const entries = [{ address: '', state: null as unknown }]
  let at = 0
  const heard = new Set<(event: Event) => void>()
  const port: RoutePort = {
    read: () => entries[at]?.address ?? '',
    state: () => entries[at]?.state ?? null,
    push: (address, state) => {
      entries.splice(at + 1, entries.length, { address, state })
      at += 1
    },
    replace: (address, state) => void (entries[at] = { address, state }),
    back: () => undefined,
    reload: () => undefined,
    listen: (call) => (heard.add(call), () => heard.delete(call)),
  }
  const arrive = (by: number) => {
    at += by
    for (const call of heard) call(new Event('popstate'))
  }
  return { port, arrive, address: () => entries[at]?.address }
}

function window() {
  const store = createPageStore({ post: () => undefined, saved: null, save: () => undefined })
  const shown = () => {
    const { route } = store.snapshot()
    return 'session' in route ? String(route.session) : null
  }
  const listed = (ids: string[]) =>
    store.receive({
      type: 'ops',
      ops: [
        {
          op: 'snapshot',
          state: {
            ...EMPTY_STATE,
            listing: 'complete',
            sessions: ids.map((id) => ({ id }) as never),
          },
        },
      ],
    })
  return { store, shown, listed }
}

test('the place the address names opens: its chat in front, Settings over it', () => {
  const { store, shown } = window()
  const first = {
    ...HERE,
    chat: chat('s9'),
    settings: { section: 'agents' as const, machine: null, here: false },
  }
  openWindowRoute({
    store,
    first,
    named: true,
    carried: null,
    kept: session('s1'),
    port: tab().port,
  })
  expect(shown()).toBe('s9')
  expect(routeNow()).toEqual(first)
})

test('an address that names no place opens on the chat kept; one that names a place keeps to it', () => {
  const kept = window()
  openWindowRoute({
    store: kept.store,
    first: HERE,
    named: false,
    carried: null,
    kept: session('s1'),
    port: tab().port,
  })
  expect(kept.shown()).toBe('s1')
  expect(routeNow().chat).toBe(chat('s1'))
  stopRoute()
  const named = window()
  openWindowRoute({
    store: named.store,
    first: HERE,
    named: true,
    carried: null,
    kept: session('s1'),
    port: tab().port,
  })
  expect(named.shown()).toBeNull()
  stopRoute()
  const carried = window()
  openWindowRoute({
    store: carried.store,
    first: { ...HERE, chat: chat('s9') },
    named: true,
    carried: session('s4'),
    kept: null,
    port: tab().port,
  })
  expect(carried.shown()).toBe('s4')
})

test('a chat picked writes the address in place and takes Settings off; Back brings the one before', () => {
  const { store, shown } = window()
  const browser = tab()
  const first = {
    ...HERE,
    chat: chat('s1'),
    settings: { section: 'agents' as const, machine: null, here: false },
  }
  openWindowRoute({ store, first, named: true, carried: null, kept: null, port: browser.port })
  store.host.navigate(session('s2'))
  expect(browser.address()).toBe('#/machines/m1/projects/p1/chats/s2')
  expect(routeNow().settings).toBeNull()
  browser.port.push('#/machines/m1/projects/p1/chats/s3/settings/agents', {})
  browser.arrive(0)
  expect(shown()).toBe('s3')
  expect(routeNow().settings?.section).toBe('agents')
})

test('a chat named that the machine no longer has gives way to a new chat, quietly', () => {
  const { store, shown, listed } = window()
  const browser = tab()
  const first = {
    ...HERE,
    chat: chat('gone'),
    settings: { section: 'agents' as const, machine: null, here: false },
  }
  openWindowRoute({ store, first, named: true, carried: null, kept: null, port: browser.port })
  listed(['s1'])
  expect(shown()).toBeNull()
  expect(browser.address()).toBe('#/machines/m1/projects/p1/settings/agents')
})

test('a link or Back that names a deleted chat in the open window gives way the same', () => {
  const { store, shown, listed } = window()
  const browser = tab()
  openWindowRoute({
    store,
    first: HERE,
    named: true,
    carried: null,
    kept: null,
    port: browser.port,
  })
  listed(['s1'])
  browser.port.push('#/machines/m1/projects/p1/chats/gone', {})
  browser.arrive(0)
  expect(shown()).toBeNull()
  expect(browser.address()).toBe('#/machines/m1/projects/p1')
})

test('with no machine Settings is a step Back leaves for the window, not for another app', () => {
  const bare = tab()
  const stop = openBareRoute(bare.port)
  goTo({ ...NO_PLACE, settings: { section: null, machine: null, here: false } }, 'step')
  expect(bare.address()).toBe('#/settings')
  bare.arrive(-1)
  expect(routeNow()).toEqual(NO_PLACE)

  // A machine joined: its window's route started before this one was told to stop, and stays.
  openWindowRoute({
    store: window().store,
    first: HERE,
    named: true,
    carried: null,
    kept: null,
    port: tab().port,
  })
  stop()
  expect(routeNow()).toEqual(HERE)
})
