/**
 * Tab History (⌘Y, Window › Tab History) as a person asks for it: the session's tabs under the
 * bar's ⋯, a closed one drawn quieter and opened again as it is picked, an open one shown; the ⋯
 * itself still opens the window's own commands, Tab History among them.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act, useRef } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { HostProvider } from '../src/host.tsx'
import { createPageStore } from '../src/page/store.ts'
import { SlotsProvider } from '../src/slots.tsx'
import type { DocsStore } from '../src/workspace/docs-store.ts'
import { createDocsStore, useWorkDocs } from '../src/workspace/docs-store.ts'
import { closed, opened } from '../src/workspace/docs.ts'
import type { Terminals } from '../src/workspace/front.ts'
import { useFront } from '../src/workspace/front.ts'
import { TitleBar } from '../src/workspace/title-bar.tsx'
import { menuFired } from '../src/workspace/use-workspace-keys.ts'
import { useFind } from '../src/workspace/workspace-acts.ts'
import { openPage } from './support/page.ts'

const page = openPage()
const frames = [globalThis.requestAnimationFrame, globalThis.cancelAnimationFrame] as const
Object.assign(globalThis, {
  requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
  cancelAnimationFrame: (id: number) => clearTimeout(id),
})
let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  document.body.innerHTML = ''
})
afterAll(async () => {
  Object.assign(globalThis, { requestAnimationFrame: frames[0], cancelAnimationFrame: frames[1] })
  await page.happyDOM.close()
})

const nothing = () => undefined
const store = createPageStore({ post: nothing, saved: null, save: nothing })
const route = { kind: 'home' } as const
const terminal = { show: nothing, add: nothing } as unknown as Terminals

function Bar({ kept }: { readonly kept: DocsStore }) {
  const work = useWorkDocs(kept, 's1')
  const front = useFront(work, route, nothing)
  const place = useRef<HTMLDivElement>(null)
  const find = useFind({
    store,
    work,
    front,
    terminal,
    showSide: nothing,
    root: place,
    switches: false,
    toggle: nothing,
    host: {},
  })
  return (
    <TitleBar
      lead={null}
      store={store}
      find={find}
      front={front}
      work={work}
      terminal={terminal}
      places={{ chats: nothing, page: nothing }}
      toggle={nothing}
      visible
      phone={null}
      project
      layer={null}
      support={nothing}
    />
  )
}

/** The window's bar over a session with cart.ts open and old.ts closed. */
async function bar(empty = false) {
  const kept = createDocsStore({ getItem: () => null, setItem: nothing }, 'docs', nothing)
  if (!empty)
    kept.change('s1', (now) => {
      const both = opened(opened(now, { kind: 'file', path: 'src/old.ts' }), {
        kind: 'file',
        path: 'src/cart.ts',
      })
      return closed(both, 'f:src/old.ts')
    })
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () =>
    root?.render(
      <HostProvider value={store.host}>
        <SlotsProvider value={{}}>
          <Bar kept={kept} />
        </SlotsProvider>
      </HostProvider>,
    ),
  )
  return kept
}

const rows = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
const words = () => rows().map((row) => row.textContent)
const pick = (part: string) =>
  act(async () =>
    rows()
      .find((row) => row.textContent?.includes(part))
      ?.click(),
  )
const more = () =>
  document.querySelector<HTMLButtonElement>('button[aria-label="More Window Actions"]')

test('asked for, the session’s tabs are listed, and a closed one picked opens again in front', async () => {
  const kept = await bar()
  await act(async () => menuFired('history'))
  expect(document.querySelector('[role="menu"]')?.getAttribute('aria-label')).toBe('Tab History')
  expect(words()).toEqual(['old.tssrc/old.ts · closed', 'cart.tssrc/cart.ts · open'])
  await pick('old.ts')
  expect(words()).toEqual([])
  expect(kept.get('s1').front).toBe('f:src/old.ts')
  expect(kept.get('s1').closed).toBeUndefined()
  // The keys are the bar's again, not nowhere.
  expect(document.activeElement).toBe(more())
})

test('an open one picked is shown', async () => {
  const kept = await bar()
  kept.change('s1', (now) => opened(now, { kind: 'board' }))
  await act(async () => menuFired('history'))
  await pick('cart.ts')
  expect(kept.get('s1').front).toBe('f:src/cart.ts')
})

test('a session with no tabs says so', async () => {
  await bar(true)
  await act(async () => menuFired('history'))
  expect(words()).toEqual(['No History'])
})

test('⋯ keeps the window’s commands, Tab History among them, also after the list was up', async () => {
  await bar()
  await act(async () => menuFired('history'))
  await act(async () => more()?.click())
  expect(words()).toEqual([])
  await act(async () => more()?.click())
  expect(words()).toContain('Settings')
  // Asked for over the commands, the list takes their place.
  await act(async () => menuFired('history'))
  expect(words()[0]).toContain('old.ts')
  const escape = new page.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
  await act(async () => void document.dispatchEvent(escape as unknown as Event))
  expect(words()).toEqual([])
  await act(async () => more()?.click())
  expect(words()).toContain('Settings')
  await pick('Tab History')
  expect(words()).toEqual(['old.tssrc/old.ts · closed', 'cart.tssrc/cart.ts · open'])
})
