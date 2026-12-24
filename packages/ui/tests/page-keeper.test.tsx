/**
 * The window's pages kept in step with its documents (TERM-136): a page lives while some work
 * session has its tab and is ended with the last one; its title names its tab once it comes; the
 * address it moves to is kept in its document, so it comes back there, unless the move failed.
 */
import { afterAll, describe, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { PageKeeper, usePageTitles } from '../src/web/page-keeper.tsx'
import { WebPagesContext } from '../src/web/web-context.ts'
import type { PageState, WebPages } from '../src/web/web-pages.ts'
import { createDocsStore } from '../src/workspace/docs-store.ts'
import { closed, docKey, opened } from '../src/workspace/docs.ts'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())

/** A platform that records what the keeper asks and lets the test speak for each page. */
function platform() {
  const closedIds: string[] = []
  const heard = new Map<string, (state: PageState) => void>()
  const pages: WebPages = {
    open: () => undefined,
    close: (id) => void closedIds.push(id),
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
  return { pages, closedIds, heard }
}

function docsStore() {
  const kept = new Map<string, string>()
  return createDocsStore(
    { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => void kept.set(key, value) },
    'docs',
    () => undefined,
  )
}

let titleNow: string | undefined
function Title() {
  titleNow = usePageTitles().get('p1')
  return null
}

const state = (over: Partial<PageState>): PageState => ({
  url: 'http://localhost:5173/',
  title: '',
  loading: false,
  back: false,
  forward: false,
  failed: null,
  epoch: null,
  ...over,
})

const doc = { kind: 'page', id: 'p1', url: 'http://localhost:5173/' } as const

describe('the window keeps its pages', () => {
  test('follows a page tab, names it, keeps its address, and ends it with its last tab', async () => {
    const { pages, closedIds, heard } = platform()
    const docs = docsStore()
    const root = createRoot(document.body.appendChild(document.createElement('div')))
    await act(async () => {
      root.render(
        <WebPagesContext.Provider value={pages}>
          <PageKeeper docs={docs} />
          <Title />
        </WebPagesContext.Provider>,
      )
    })
    await act(async () => {
      docs.change('s1', (now) => opened(now, doc))
      docs.change('s2', (now) => opened(now, doc))
    })
    expect(heard.has('p1')).toBe(true)

    await act(async () => heard.get('p1')?.(state({ url: 'http://localhost:5173/a', title: 'A' })))
    expect(titleNow).toBe('A')
    expect(docs.get('s1').docs[0]).toEqual({ ...doc, url: 'http://localhost:5173/a' })

    // A page that did not load keeps the address it last had.
    await act(async () => heard.get('p1')?.(state({ url: 'http://nope/', failed: 'No.' })))
    expect(docs.get('s2').docs[0]).toEqual({ ...doc, url: 'http://localhost:5173/a' })

    await act(async () => docs.change('s1', (now) => closed(now, docKey(doc))))
    expect(closedIds).toEqual([])
    await act(async () => docs.change('s2', (now) => closed(now, docKey(doc))))
    expect(closedIds).toEqual(['p1'])
    expect(heard.has('p1')).toBe(false)
    expect(titleNow).toBeUndefined()
    await act(async () => root.unmount())
  })

  test('keeps nothing where the platform shows no pages', async () => {
    const docs = docsStore()
    const root = createRoot(document.body.appendChild(document.createElement('div')))
    await act(async () => root.render(<PageKeeper docs={docs} />))
    await act(async () => docs.change('s1', (now) => opened(now, doc)))
    expect(docs.get('s1').docs).toEqual([doc])
    await act(async () => root.unmount())
  })
})
