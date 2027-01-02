/**
 * The ways into a section of Settings from the window's own places (the start page's Add a Coding
 * Agent…, the composer's Add Agent…, Plan Usage, This Computer): in the workspace every host (the
 * Mac app, a browser, the phone) shows Settings as the side's layer (`HostPlaces.page`), and each
 * way lands on its own section, not on the one Settings showed last.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { NO_PLACE } from '@localix-code/contracts'

import { askSettings, useSettingsAt } from '../src/workspace/settings-at.ts'
import {
  HistoryProvider,
  useShowAgents,
  useShowThisComputer,
  useShowUsage,
} from '../src/home/history.tsx'
import { HostProvider } from '../src/host.tsx'
import { createPageStore } from '../src/page/store.ts'
import { SlotsProvider } from '../src/slots.tsx'
import { openSettings, popSide, useSideTop } from '../src/workspace/side-stack.tsx'
import { startRoute, stopRoute } from '../src/workspace/window-router.ts'
import { openPage } from './support/page.ts'
import { standInTab } from './support/route-port.ts'

const page = openPage()
afterAll(() => page.close())
afterEach(() => {
  popSide()
  stopRoute()
})
Object.assign(globalThis, { requestAnimationFrame: (run: () => void) => setTimeout(run, 0) })

const store = createPageStore({ post: () => undefined, saved: null, save: () => undefined })

/** What a way in opened: the side's layer, and the section Settings shows. */
let seen: { readonly top: string | null; readonly place: string } = { top: null, place: '' }
let ways: Record<'agents' | 'usage' | 'computer', (() => void) | null> = {
  agents: null,
  usage: null,
  computer: null,
}

function Reader() {
  const top = useSideTop()
  const at = useSettingsAt()
  seen = { top, place: at.place }
  ways = { agents: useShowAgents(), usage: useShowUsage(), computer: useShowThisComputer() }
  return null
}

async function drawn() {
  const tab = standInTab()
  // Back arrives as a tab's does: the entry before is stood on, and the router hears it.
  startRoute({ ...tab.port, back: () => tab.arrive(-1) }, NO_PLACE)
  const element = page.document.createElement('div')
  page.document.body.append(element)
  const root = createRoot(element as unknown as HTMLElement)
  // The workspace's places, as every host's window has them.
  const places = { chats: () => undefined, page: openSettings }
  await act(async () =>
    root.render(
      <HostProvider value={store.host}>
        <SlotsProvider value={{ places }}>
          <HistoryProvider state={store.snapshot().view} route={{ kind: 'home' }}>
            <Reader />
          </HistoryProvider>
        </SlotsProvider>
      </HostProvider>,
    ),
  )
  return () => act(async () => root.unmount())
}

for (const [way, place] of [
  ['agents', 'agents'],
  ['usage', 'usage'],
  ['computer', 'computers'],
] as const) {
  test(`the ${way} way in opens Settings on its own section, after another was shown`, async () => {
    const done = await drawn()
    // Settings showed General last, then was shut.
    askSettings('general')
    popSide()
    await act(async () => ways[way]?.())
    expect(seen.top).toBe('settings')
    expect(seen.place).toBe(place)
    await done()
  })
}
