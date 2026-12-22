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
let root: Root | null = null
afterEach(async () => {
  stopRoute()
  await act(async () => root?.unmount())
})
afterAll(async () => {
  Object.assign(globalThis, { history: real })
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
      dispatchEvent(new Event('popstate'))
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
