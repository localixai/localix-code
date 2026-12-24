/**
 * A window's page followed through a load (`hands/page-load.ts`): the answer is the state a load
 * that began after the ask ended in. A new view's first word (its blank, not loading, no load
 * committed) is not that end, nor is a stop between a load's start and its commit; a load that
 * failed ends it; and when nothing begins the page is answered as it stands.
 */
import { describe, expect, test } from 'bun:test'

import type { PageState, WebPages } from '@localix-code/ui'

import { followLoad } from '../src/host/hands/page-load.ts'

const none = () => undefined

const state = (over: Partial<PageState>): PageState => ({
  url: 'about:blank',
  title: '',
  loading: false,
  back: false,
  forward: false,
  failed: null,
  epoch: null,
  ...over,
})

/** A page whose states the test tells, the last at once to a new follower. */
function page(first: PageState) {
  let now = first
  const heard = new Set<(state: PageState) => void>()
  const pages: WebPages = {
    open: none,
    close: none,
    place: none,
    go: none,
    follow: (_id, listener) => {
      heard.add(listener)
      listener(now)
      return () => void heard.delete(listener)
    },
    find: () => Promise.resolve({ at: 0, total: 0 }),
    size: none,
    pick: () => Promise.resolve(null),
    marks: () => undefined,
    unpick: () => undefined,
    live: () => ['p'],
  }
  const tell = (next: PageState) => {
    now = next
    for (const listener of heard) listener(next)
  }
  return { pages, tell }
}

const BOUNDS = { beginMs: 200, endMs: 1000 }
const URL = 'http://192.168.64.1:5342/'

describe('a page followed through a load', () => {
  test("a new view's blank before its load is not the load's end", async () => {
    const { pages, tell } = page(state({ url: URL, loading: true }))
    const answer = followLoad(pages, 'p', none, BOUNDS)
    tell(state({ url: 'about:blank' }))
    tell(state({ url: URL, loading: true }))
    tell(state({ url: URL, loading: true, epoch: 'e1' }))
    tell(state({ url: URL, title: 'Checkout', epoch: 'e1' }))
    expect(await answer).toMatchObject({ url: URL, title: 'Checkout', epoch: 'e1' })
  })

  test('a load moved to from a page that stood is followed to its commit', async () => {
    const { pages, tell } = page(state({ url: 'http://a.test/', epoch: 'e1' }))
    const answer = followLoad(
      pages,
      'p',
      () => {
        tell(state({ url: 'http://a.test/', loading: true, epoch: 'e1' }))
        tell(state({ url: 'http://a.test/', epoch: 'e1' }))
        tell(state({ url: URL, loading: true, epoch: 'e2' }))
        tell(state({ url: URL, epoch: 'e2' }))
      },
      BOUNDS,
    )
    expect(await answer).toMatchObject({ url: URL, epoch: 'e2' })
  })

  test('a load that failed ends it', async () => {
    const { pages, tell } = page(state({ url: URL, loading: true }))
    const answer = followLoad(pages, 'p', none, BOUNDS)
    tell(state({ url: URL, failed: 'Nothing answered at 192.168.64.1:5342.' }))
    expect(await answer).toMatchObject({ failed: 'Nothing answered at 192.168.64.1:5342.' })
  })

  test('nothing begun: the page as it stands', async () => {
    const { pages } = page(state({ url: URL, epoch: 'e1' }))
    expect(await followLoad(pages, 'p', none, BOUNDS)).toMatchObject({ url: URL, epoch: 'e1' })
  })
})
