/**
 * The window's pages as a message reads them (TERM-136): a page chip asks what its page is now,
 * answered from the state the platform last told, the person's selection on it read then (never
 * a reason for the message to fail: none, or one that does not come in time, is ''), and the
 * agent's tools offered while Agent access is on; a page the window no longer has, and a Chrome
 * tab, are not this window's to tell (null), so the chip says it closed. Its open pages are listed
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

const LIVE = new Map([['p1', STATE]])

describe('the window reads its pages for a message', () => {
  test('a live page is its address, title and load, with no action offered to the agent', async () => {
    const read = pageReader(pagesOf(LIVE))
    expect(await read({ kind: 'internal', id: 'p1' })).toEqual({
      url: STATE.url,
      title: 'Profile',
      epoch: 'run-3',
      selection: '',
      agent: false,
    })
  })

  test("the person's selection is read as the message goes, and the agent may act while allowed", async () => {
    const asked: string[] = []
    let allowed = true
    const read = pageReader(pagesOf(LIVE), {
      selection: async (id) => {
        asked.push(id)
        return 'Total: $42'
      },
      agent: () => allowed,
    })
    expect(await read({ kind: 'internal', id: 'p1' })).toMatchObject({
      selection: 'Total: $42',
      agent: true,
    })
    allowed = false
    expect(await read({ kind: 'internal', id: 'p1' })).toMatchObject({ agent: false })
    expect(asked).toEqual(['p1', 'p1'])
  })

  test('a selection that fails or does not come in time is none, and the message goes', async () => {
    const failing = pageReader(pagesOf(LIVE), {
      selection: () => Promise.reject(new Error('the page has no probe')),
      agent: () => true,
    })
    expect(await failing({ kind: 'internal', id: 'p1' })).toMatchObject({ selection: '' })
    const late = pageReader(pagesOf(LIVE), {
      selection: () => new Promise<string>(() => undefined),
      agent: () => true,
      selectionMs: 10,
    })
    expect(await late({ kind: 'internal', id: 'p1' })).toMatchObject({ selection: '' })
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
