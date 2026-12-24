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

import type { DocsStore } from '@localix-code/ui'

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
    marks: () => undefined,
    unpick: () => undefined,
    live: () => [...live.keys()],
  }
}

const LIVE = new Map([['p1', STATE]])

/** The window's documents: each chat's page tabs by id and the address each was last at. */
function docsOf(...chats: (readonly (readonly [string, string])[])[]): Pick<DocsStore, 'every'> {
  return {
    every: () =>
      chats.map((pages) => ({
        docs: pages.map(([id, url]) => ({ kind: 'page' as const, id, url })),
        front: null,
      })),
  }
}

/** A page tab for `p1`, whatever else is open. */
const DOCS = docsOf([['p1', STATE.url]])

describe('the window reads its pages for a message', () => {
  test('a live page is its address, title and load, with no action offered to the agent', async () => {
    const read = pageReader(pagesOf(LIVE), DOCS)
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
    const read = pageReader(pagesOf(LIVE), DOCS, {
      selection: async (id) => {
        asked.push(id)
        return 'Total: $42'
      },
      agent: () => allowed,
      log: () => undefined,
    })
    expect(await read({ kind: 'internal', id: 'p1' })).toMatchObject({
      selection: 'Total: $42',
      agent: true,
    })
    allowed = false
    expect(await read({ kind: 'internal', id: 'p1' })).toMatchObject({ agent: false })
    expect(asked).toEqual(['p1', 'p1'])
  })

  test('a selection that fails, is no text or comes late is none, said to the log, and the message goes', async () => {
    const logged: string[] = []
    const reading = (selection: () => Promise<unknown>) =>
      pageReader(pagesOf(LIVE), DOCS, {
        selection,
        agent: () => true,
        log: (text) => void logged.push(text),
        selectionMs: 10,
      })
    const failing = reading(() => Promise.reject(new Error('the page has no probe')))
    expect(await failing({ kind: 'internal', id: 'p1' })).toMatchObject({ selection: '' })
    const odd = reading(async () => 42)
    expect(await odd({ kind: 'internal', id: 'p1' })).toMatchObject({ selection: '' })
    const late = reading(() => new Promise<string>(() => undefined))
    expect(await late({ kind: 'internal', id: 'p1' })).toMatchObject({ selection: '' })
    expect(logged).toEqual([
      'page p1: no selection read (the page has no probe)',
      "page p1: no selection read (the probe's selection is no text)",
      'page p1: no selection read (no answer within 10 ms)',
    ])
  })

  test('a page the window no longer has, and a Chrome tab, are none', async () => {
    const read = pageReader(pagesOf(new Map()), docsOf([]))
    expect(await read({ kind: 'internal', id: 'gone' })).toBeNull()
    expect(await read({ kind: 'chrome', tab: 7 })).toBeNull()
  })

  test('a page tab not loaded yet is open at its address, with no load and no selection', async () => {
    let asked = false
    const read = pageReader(pagesOf(new Map()), docsOf([], [['p7', 'https://docs.test/a']]), {
      selection: async () => {
        asked = true
        return 'x'
      },
      agent: () => true,
      log: () => undefined,
    })
    expect(await read({ kind: 'internal', id: 'p7' })).toEqual({
      url: 'https://docs.test/a',
      title: '',
      epoch: null,
      selection: '',
      agent: true,
    })
    expect(asked).toBe(false)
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
      docsOf([
        ['p1', STATE.url],
        ['p2', 'http://localhost:3000/'],
      ]),
      () => new Map(),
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

  test('a page tab not loaded yet is listed too, once, by its title if known, else its host', () => {
    const list = pageList(
      pagesOf(LIVE),
      docsOf(
        [
          ['p1', STATE.url],
          ['p8', 'https://docs.test/guide'],
        ],
        [
          ['p8', 'https://docs.test/guide'],
          ['p9', 'https://shop.test/cart'],
        ],
      ),
      () => new Map([['p9', 'Cart']]),
    )
    expect(list().map((ref) => [ref.url, ref.label, ref.epoch])).toEqual([
      [STATE.url, 'Profile', 'run-3'],
      ['https://docs.test/guide', 'docs.test', null],
      ['https://shop.test/cart', 'Cart', null],
    ])
    expect(list()[1]).toEqual({
      kind: 'page',
      target: { kind: 'internal', id: 'p8' },
      url: 'https://docs.test/guide',
      label: 'docs.test',
      epoch: null,
    })
  })

  test('none open, none listed', () => {
    expect(pageList(pagesOf(new Map()), docsOf([]), () => new Map())()).toEqual([])
  })
})
