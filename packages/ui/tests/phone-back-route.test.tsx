/**
 * A chat opened from a phone's drawer: its place is written while the history still stands on the
 * drawer's own entry, and the drawer, as it shuts, steps back to the entry under it, which names
 * the place from before. The window stays on the chat, and the entry it lands on names it from
 * then on, whichever of the two heard the history first.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act, useState } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type { WindowRoute } from '@localix-code/contracts'
import { NO_PLACE, writeRoute } from '@localix-code/contracts'

import { usePhoneBack } from '../src/workspace/phone-back.ts'
import type { RoutePort } from '../src/workspace/window-router.ts'
import {
  goTo,
  PAGE_ROUTE_PORT,
  routeNow,
  startRoute,
  stopRoute,
} from '../src/workspace/window-router.ts'
import { openPage } from './support/page.ts'

const page = openPage()
const real = globalThis.history

/** Who listens for the history, in the order they came. A browser calls them so for a step it made
 *  itself, whatever `capture` says; an event dispatched by hand would put capture first, and a test
 *  by it passed while the app's chats sprang back (0.20.0). */
const hearing: ((event: Event) => void)[] = []
const listen = globalThis.addEventListener
const unlisten = globalThis.removeEventListener
Object.assign(globalThis, {
  addEventListener: (type: string, heard: (event: Event) => void, how?: unknown) =>
    type === 'popstate'
      ? void hearing.push(heard)
      : listen(type, heard as () => void, how as undefined),
  removeEventListener: (type: string, heard: (event: Event) => void, how?: unknown) =>
    type === 'popstate'
      ? void hearing.splice(hearing.indexOf(heard) >>> 0, 1)
      : unlisten(type, heard as () => void, how as undefined),
})
let root: Root | null = null
afterEach(async () => {
  stopRoute()
  await act(async () => root?.unmount())
})
afterAll(async () => {
  Object.assign(globalThis, {
    history: real,
    addEventListener: listen,
    removeEventListener: unlisten,
  })
  await page.happyDOM.close()
})

/** The tab's history as entries with their addresses, whose steps back arrive when told to; the
 *  router hears it as it hears the page's own. */
function standInHistory() {
  const entries: { address: string; state: unknown }[] = [{ address: '', state: null }]
  let at = 0
  const now = () => entries[at] ?? { address: '', state: null }
  const write = (address: string, state: unknown) => {
    entries[at] = { address, state }
  }
  const push = (address: string, state: unknown) => {
    entries.splice(at + 1)
    at += 1
    write(address, state)
  }
  const history = {
    get state() {
      return now().state
    },
    pushState: (state: unknown) => push(now().address, state),
    go: () => undefined,
  }
  Object.assign(globalThis, { history })
  const port: RoutePort = {
    ...PAGE_ROUTE_PORT,
    read: () => now().address,
    state: () => now().state,
    push,
    replace: write,
  }
  const back = () => {
    at -= 1
    act(() => {
      const event = new Event('popstate')
      hearing.slice().forEach((heard) => heard(event))
    })
  }
  return { port, back, address: () => now().address }
}

const HOME: WindowRoute = { ...NO_PLACE, machine: 'm1', project: 'p1' }
const CHAT: WindowRoute = { ...HOME, chat: 's9' as WindowRoute['chat'] }

let set: (open: boolean) => void = () => undefined

function Drawer() {
  const [open, setOpen] = useState(false)
  set = setOpen
  usePhoneBack(true, [{ open, close: () => setOpen(false) }])
  return null
}

const drawn = async () => {
  root = createRoot(document.createElement('div'))
  await act(async () => root?.render(<Drawer />))
}

for (const first of ['the drawer', 'the window'] as const)
  test(`a chat opened from the drawer stays open once it has shut, ${first} hearing first`, async () => {
    const tab = standInHistory()
    if (first === 'the drawer') await drawn()
    startRoute(tab.port, HOME)
    if (first === 'the window') await drawn()
    await act(async () => set(true))
    await act(async () => {
      goTo(CHAT, 'place')
      set(false)
    })
    tab.back()
    expect(routeNow()).toEqual(CHAT)
    expect(tab.address()).toBe(writeRoute(CHAT))
    // The drawer opened again and shut by the person's Back leaves the chat where it is.
    await act(async () => set(true))
    tab.back()
    expect(routeNow()).toEqual(CHAT)
  })

test('a chat stays open though its window was drawn anew as the drawer shut', async () => {
  const tab = standInHistory()
  const steps: number[] = []
  Object.assign(globalThis.history, { go: (by: number) => steps.push(by) })
  startRoute(tab.port, HOME)
  await drawn()
  await act(async () => set(true))
  await act(async () => {
    goTo(CHAT, 'place')
    set(false)
  })
  // The first chat of a project draws the workspace anew before the step back has arrived.
  await act(async () => root?.unmount())
  await drawn()
  expect(steps).toEqual([-1])
  tab.back()
  expect(routeNow()).toEqual(CHAT)
  expect(tab.address()).toBe(writeRoute(CHAT))
  // The new window's drawer has its own steps after that.
  await act(async () => set(true))
  tab.back()
  expect(routeNow()).toEqual(CHAT)
})

test('a step that arrives with no workspace drawn is not taken for the next Back', async () => {
  const tab = standInHistory()
  startRoute(tab.port, HOME)
  await drawn()
  await act(async () => set(true))
  await act(async () => {
    goTo(CHAT, 'place')
    set(false)
  })
  await act(async () => root?.unmount())
  tab.back()
  await drawn()
  const next: WindowRoute = { ...HOME, chat: 's10' as WindowRoute['chat'] }
  await act(async () => goTo(next, 'step'))
  tab.back()
  expect(routeNow()).toEqual(CHAT)
})

test('a project opened in the same page leaves its chats to open as before', async () => {
  const tab = standInHistory()
  startRoute(tab.port, HOME)
  await drawn()
  // The window turned to another project with no reload: its route starts anew, after the drawer.
  const other: WindowRoute = { ...HOME, project: 'p2' }
  startRoute(tab.port, other)
  await act(async () => set(true))
  await act(async () => {
    set(false)
    goTo({ ...other, chat: CHAT.chat }, 'place')
  })
  tab.back()
  expect(routeNow()).toEqual({ ...other, chat: CHAT.chat })
})
