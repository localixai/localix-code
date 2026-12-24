/**
 * The page in front as the chat is told of it (TERM-136): a `page` ref naming the live page by its
 * id in the window, its address, title and load, so the composer offers it as context the way it
 * offers the file in front; named by its address until it has a title; told again for a new load,
 * and nothing once no page is in front or the platform shows none.
 */
import { afterAll, describe, expect, test } from 'bun:test'
import type { ContextRef } from '@localix-code/contracts'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { WebPagesContext } from '../src/web/web-context.ts'
import type { PageState, WebPages } from '../src/web/web-pages.ts'
import type { PageStore } from '../src/page/store.ts'
import { pageSight, usePageSight } from '../src/web/page-sight.ts'
import type { Doc } from '../src/workspace/docs.ts'
import { useTellChat } from '../src/workspace/tell-chat.ts'
import { openPage } from './support/page.ts'

const window = openPage()
afterAll(() => window.close())

const state = (over: Partial<PageState>): PageState => ({
  url: 'http://localhost:5173/settings',
  title: 'Profile',
  loading: false,
  back: false,
  forward: false,
  failed: null,
  epoch: 'e1',
  ...over,
})

/** A platform whose pages the test speaks for. */
function platform() {
  const heard = new Map<string, (state: PageState) => void>()
  const pages: WebPages = {
    open: () => undefined,
    close: () => undefined,
    place: () => undefined,
    go: () => undefined,
    follow: (id, listener) => {
      heard.set(id, listener)
      return () => void heard.delete(id)
    },
    find: () => Promise.resolve({ at: 0, total: 0 }),
    size: () => undefined,
    pick: () => Promise.resolve(null),
    marks: () => undefined,
    unpick: () => undefined,
    live: () => [...heard.keys()],
  }
  return { pages, heard }
}

let seen: ContextRef | null = null
function Sight(props: { readonly id: string | null }) {
  seen = usePageSight(props.id)
  return null
}

describe('the page in front, told to the chat', () => {
  test('is a page ref by its id in the window, its address, title and load', () => {
    expect(pageSight('p1', state({}))).toEqual({
      kind: 'page',
      target: { kind: 'internal', id: 'p1' },
      url: 'http://localhost:5173/settings',
      label: 'Profile',
      epoch: 'e1',
    })
    expect(pageSight('p1', state({ title: '  ' }))).toMatchObject({
      label: 'http://localhost:5173/settings',
    })
  })

  test('follows the page as it goes, and is nothing with no page in front', async () => {
    const { pages, heard } = platform()
    const root = createRoot(document.body.appendChild(document.createElement('div')))
    const draw = (id: string | null) =>
      root.render(
        <WebPagesContext.Provider value={pages}>
          <Sight id={id} />
        </WebPagesContext.Provider>,
      )
    await act(async () => draw('p1'))
    expect(seen).toBeNull()
    await act(async () => heard.get('p1')?.(state({})))
    expect(seen).toMatchObject({ target: { kind: 'internal', id: 'p1' }, epoch: 'e1' })
    await act(async () => heard.get('p1')?.(state({ url: 'http://localhost:5173/a', epoch: 'e2' })))
    expect(seen).toMatchObject({ url: 'http://localhost:5173/a', epoch: 'e2' })
    await act(async () => draw(null))
    expect(seen).toBeNull()
    expect(heard.has('p1')).toBe(false)
    await act(async () => root.unmount())
  })

  test('is nothing where the platform shows no pages', async () => {
    const root = createRoot(document.body.appendChild(document.createElement('div')))
    await act(async () => root.render(<Sight id="p1" />))
    expect(seen).toBeNull()
    await act(async () => root.unmount())
  })
})

describe('the workspace tells its chat the page in front', () => {
  test('as the sight, beside no editor', async () => {
    const { pages, heard } = platform()
    const told: unknown[] = []
    const store = { receive: (message: unknown) => void told.push(message) } as unknown as PageStore
    const page: Doc = { kind: 'page', id: 'p1', url: 'http://localhost:5173/settings' }
    function Tell() {
      useTellChat(store, '/work', page, [])
      return null
    }
    const root = createRoot(document.body.appendChild(document.createElement('div')))
    await act(async () =>
      root.render(
        <WebPagesContext.Provider value={pages}>
          <Tell />
        </WebPagesContext.Provider>,
      ),
    )
    await act(async () => heard.get('p1')?.(state({})))
    expect(told).toContainEqual({ type: 'sight', sight: pageSight('p1', state({})) })
    await act(async () => root.unmount())
  })
})
