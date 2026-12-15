/**
 * The window's pages as a message reads them (TERM-136): a page chip asks what its page is now,
 * answered from the state the platform last told, with no action offered to the agent (the
 * window's tool does not act on its pages); a page the window no longer has, and a Chrome tab,
 * are not this window's to tell (null), so the chip says it closed. Its open pages are listed
 * for the `@` list as the chips of the page in front name them.
 */
import { describe, expect, test } from 'bun:test'

import type { PageState, WebPages } from '@localix-code/ui'

import { pageList, pageReader } from '../src/host/page-reader.ts'

const STATE: PageState = {
  url: 'http://localhost:5173/settings',
  title: 'Profile',
  loading: false,
  back: false,
  forward: false,
  failed: null,
  epoch: 'run-3',
}

const none = () => undefined

/** Pages that hold `live`, each told at once to a follower, as the platform's do. */
function pagesOf(live: ReadonlyMap<string, PageState>): WebPages {
  return {
    open: none,
    close: none,
    place: none,
    go: none,
    follow: (id, heard) => {
      const state = live.get(id)
      if (state !== undefined) heard(state)
      return none
    },
    find: () => Promise.resolve({ at: 0, total: 0 }),
    size: none,
    pick: () => Promise.resolve(null),
    live: () => [...live.keys()],
  }
}

describe('the window reads its pages for a message', () => {
  test('a live page is its address, title and load, with no action offered to the agent', async () => {
    const read = pageReader(pagesOf(new Map([['p1', STATE]])))
    expect(await read({ kind: 'internal', id: 'p1' })).toEqual({
      url: STATE.url,
      title: 'Profile',
      epoch: 'run-3',
      selection: '',
      agent: false,
    })
  })

  test('a page the window no longer has, and a Chrome tab, are none', async () => {
    const read = pageReader(pagesOf(new Map()))
    expect(await read({ kind: 'internal', id: 'gone' })).toBeNull()
    expect(await read({ kind: 'chrome', tab: 7 })).toBeNull()
  })
})

describe('the window lists its open pages for the @ list', () => {
  test('each live page as its chip, by title or by address while it has none', () => {
    const untitled: PageState = { ...STATE, url: 'http://localhost:3000/', title: ' ', epoch: null }
    const list = pageList(
      pagesOf(
        new Map([
          ['p1', STATE],
          ['p2', untitled],
        ]),
      ),
    )
    expect(list()).toEqual([
      {
        kind: 'page',
        target: { kind: 'internal', id: 'p1' },
        url: STATE.url,
        label: 'Profile',
        epoch: 'run-3',
      },
      {
        kind: 'page',
        target: { kind: 'internal', id: 'p2' },
        url: 'http://localhost:3000/',
        label: 'http://localhost:3000/',
        epoch: null,
      },
    ])
  })

  test('none open, none listed', () => {
    expect(pageList(pagesOf(new Map()))()).toEqual([])
  })
})
