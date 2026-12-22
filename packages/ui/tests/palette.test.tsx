/**
 * The workspace's palette drawn: what is typed finds the project's chats and localixd's files
 * together, each scope counting what it holds; the arrows move and Return opens what they are on.
 */
import { afterAll, expect, test } from 'bun:test'
import { act, useRef } from 'react'
import { createRoot } from 'react-dom/client'

import type { SessionRow } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'

import { createPageStore } from '../src/page/store.ts'
import type { Terminals } from '../src/workspace/front.ts'
import type { WorkspaceReaders } from '../src/workspace/readers.ts'
import { WorkspacePalette } from '../src/workspace/workspace-palette.tsx'
import { openPage, typeInto } from './support/page.ts'

const page = openPage()
const frame = globalThis.requestAnimationFrame
const cancelFrame = globalThis.cancelAnimationFrame
globalThis.requestAnimationFrame = (run: FrameRequestCallback) => (run(0), 0)
globalThis.cancelAnimationFrame = () => undefined
afterAll(async () => {
  globalThis.requestAnimationFrame = frame
  globalThis.cancelAnimationFrame = cancelFrame
  await page.happyDOM.close()
})

const given = (raw: string) => {
  const id = sessionId(raw)
  if (id === null) throw new Error('no id')
  return id
}
const row = (id: string, title: string, updatedAt: number, cwd = '/w/shop'): SessionRow => ({
  id: given(id),
  title,
  cwd,
  harness: null,
  turn: 'idle',
  updatedAt,
  orderAt: 0,
  createdAt: null,
})

const noop = () => undefined

const field = () => document.querySelector<HTMLInputElement>('.lx-palette-field input')
const text = (selector: string) =>
  [...document.querySelectorAll(selector)].map((one) => one.textContent ?? '')
/** The entry the arrows are on. */
const here = () => field()?.getAttribute('aria-activedescendant')

const type = (typed: string) =>
  act(async () => {
    const input = field()
    if (input) typeInto(input, typed)
  })
const press = (key: string) =>
  act(async () => {
    const down = new page.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    field()?.dispatchEvent(down as unknown as Event)
  })

async function openPalette() {
  const store = createPageStore({ post: noop, saved: null, save: noop })
  store.receive({
    type: 'ops',
    ops: [
      {
        op: 'sessions',
        rows: [
          row('s1', 'Cart fix', 1),
          row('s2', '  ', 2),
          row('s3', 'Cart elsewhere', 3, '/w/blog'),
        ],
        listing: 'complete',
      },
    ],
  })
  const did: string[] = []
  const readers = {
    files: { search: async () => ({ matches: [{ path: 'src/cart.ts', folder: false }] }) },
  } as unknown as WorkspaceReaders
  const terminal = { show: noop, add: noop } as unknown as Terminals
  function Window() {
    const finder = useRef<HTMLButtonElement>(null)
    return (
      <>
        <button ref={finder} type="button" />
        <WorkspacePalette
          find={{ open: true, scope: 'All', set: () => did.push('closed'), finder }}
          store={store}
          readers={readers}
          folder="/w/shop"
          openFile={(path) => did.push(path)}
          showSide={noop}
          terminal={terminal}
          openProject={null}
          reopen={noop}
        />
      </>
    )
  }
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  await act(async () => root.render(<Window />))
  const unmount = async () => {
    await act(async () => root.unmount())
    node.remove()
  }
  return { did, unmount }
}

test('typing finds chats and files, the scopes count them, and Return opens where the arrow is', async () => {
  const { did, unmount } = await openPalette()
  expect(text('.lx-list-label').slice(0, 2)).toEqual(['Untitled session', 'Cart fix'])
  await type('cart')
  expect(text('.lx-list-label')).toEqual(['Cart fix', 'cart.ts'])
  expect(text('[role="tab"]')).toEqual(['All2', 'Sessions1', 'Files1', 'Commands0', 'Projects0'])
  const first = here()
  await press('ArrowDown')
  expect(here()).not.toBe(first)
  await press('Enter')
  expect(did).toEqual(['closed', 'src/cart.ts'])
  await unmount()
})
