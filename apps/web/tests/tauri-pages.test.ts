/**
 * The in-app browser over the macOS shell, against a fake shell: each ask is the shell's command
 * with its arguments, a page's state is told to its followers (the last one at once to a new
 * follower), an address a page asks a window for opens as a page tab, and a find and a pick are
 * answered by the event that names their ask; closing a page ends what waited on it. The pages
 * live are the ones opened and not yet closed.
 */
import { describe, expect, test } from 'bun:test'

import type { PageState } from '@localix-code/ui'

import type { Told } from '../src/host/platform/tauri-pages.ts'
import { tauriPages } from '../src/host/platform/tauri-pages.ts'

function fakeShell(refuse: readonly string[] = [], cuts = true) {
  const asked: { command: string; args: Record<string, unknown> }[] = []
  const tabs: string[] = []
  const warned: string[] = []
  const heard: { tell: (told: Told) => void } = { tell: () => undefined }
  const pages = tauriPages({
    invoke: async (command, args) => {
      asked.push({ command, args })
      if (refuse.includes(command)) throw new Error('no page p')
      return null
    },
    listen: (told) => (heard.tell = told),
    openTab: (url, by) => tabs.push(`${by} ${url}`),
    askTab: (url) => tabs.push(`asked ${url}`),
    warn: (text) => warned.push(text),
    keys: () => undefined,
    cuts,
  })
  return { pages, asked, tabs, warned, tell: (told: Told) => heard.tell(told) }
}

const STATE: PageState = {
  url: 'https://example.com/',
  title: 'Example',
  loading: false,
  back: true,
  forward: false,
  failed: null,
  epoch: 'a1b2-3',
}

/** A button's evidence as the Mac's pick takes it (`evidence.js`). */
const PAY = {
  element: {
    role: 'button',
    name: 'Pay now',
    selector: '#pay',
    text: 'Pay now',
    html: '<button id="pay" type="submit">Pay now</button>',
    box: { x: 24, y: 310, width: 120, height: 36 },
    viewport: { width: 1280, height: 800 },
  },
  url: 'https://shop.test/cart',
  title: 'Cart',
  epoch: 'a1b2-3',
}

const settled = () => new Promise((done) => setTimeout(done, 0))

describe('tauriPages', () => {
  test('each ask is the shell’s command with its arguments', async () => {
    const { pages, asked } = fakeShell()
    pages.open('p', 'https://example.com/')
    pages.place('p', { x: 1, y: 2, width: 3, height: 4 }, 5)
    pages.go('p', 'back')
    pages.go('p', { url: 'https://other.test/' })
    pages.size('p', { width: 375, height: 667 })
    pages.close('p')
    await settled()
    expect(asked).toEqual([
      { command: 'page_open', args: { id: 'p', url: 'https://example.com/' } },
      {
        command: 'page_place',
        args: { id: 'p', place: { x: 1, y: 2, width: 3, height: 4 }, revision: 5 },
      },
      { command: 'page_go', args: { id: 'p', to: 'back' } },
      { command: 'page_go', args: { id: 'p', to: { url: 'https://other.test/' } } },
      { command: 'page_size', args: { id: 'p', size: { width: 375, height: 667 } } },
      { command: 'page_close', args: { id: 'p' } },
    ])
  })

  test('a follower hears the page loading at first, then each state told with its epoch, the last at once', () => {
    const { pages, tell } = fakeShell()
    pages.open('p', 'https://example.com/')
    const heard: PageState[] = []
    const stop = pages.follow('p', (state) => heard.push(state))
    const opening: PageState = { ...STATE, title: '', loading: true, back: false, epoch: null }
    expect(heard).toEqual([opening])
    tell({ kind: 'state', id: 'p', state: STATE })
    tell({ kind: 'state', id: 'q', state: { ...STATE, title: 'Other' } })
    expect(heard.at(-1)).toEqual(STATE)
    stop()
    tell({ kind: 'state', id: 'p', state: { ...STATE, loading: true } })
    expect(heard).toHaveLength(2)
    const late: PageState[] = []
    pages.follow('p', (state) => late.push(state))
    expect(late).toEqual([{ ...STATE, loading: true }])
  })

  test('an address a page asks a window for opens as a page tab', () => {
    const { tell, tabs } = fakeShell()
    tell({ kind: 'new', id: 'p', url: 'https://help.test/' })
    expect(tabs).toEqual(['p https://help.test/'])
  })

  test('a find and a pick are answered by the event naming their ask', async () => {
    const { pages, asked, tell } = fakeShell()
    const found = pages.find('p', { type: 'query', text: 'pay', matchCase: false })
    const picked = pages.pick('p')
    await settled()
    expect(asked.map(({ command, args }) => [command, args['ask']])).toEqual([
      ['page_find', 1],
      ['page_pick', 2],
    ])
    expect(asked[0]?.args['find']).toEqual({ type: 'query', text: 'pay', matchCase: false })
    tell({
      kind: 'picked',
      id: 'p',
      ask: 2,
      picked: PAY,
    })
    tell({ kind: 'found', id: 'p', ask: 1, found: { at: 1, total: 3 } })
    expect(await found).toEqual({ at: 1, total: 3 })
    expect(await picked).toEqual(PAY)
  })

  test('a page closed, or a shell that refuses, ends what waits: nowhere found, nothing picked', async () => {
    const { pages } = fakeShell()
    const found = pages.find('p', { type: 'step', back: false })
    const picked = pages.pick('p')
    pages.close('p')
    expect(await found).toEqual({ at: 0, total: 0 })
    expect(await picked).toBeNull()
    const refusing = fakeShell(['page_find', 'page_pick'])
    expect(await refusing.pages.find('p', { type: 'close' })).toEqual({ at: 0, total: 0 })
    expect(await refusing.pages.pick('p')).toBeNull()
    expect(refusing.warned).toEqual([
      "a page's find: Error: no page p",
      "a page's pick: Error: no page p",
    ])
  })
})

describe('a pick let go', () => {
  test('a pick let go is ended in the page, and answers as given up at once', async () => {
    const { pages, asked, tell } = fakeShell()
    const picked = pages.pick('p')
    const other = pages.pick('q')
    pages.unpick('p')
    expect(await picked).toBeNull()
    expect(asked.map(({ command, args }) => [command, args])).toEqual([
      ['page_pick', { id: 'p', ask: 1 }],
      ['page_pick', { id: 'q', ask: 2 }],
      ['page_unpick', { id: 'p' }],
    ])
    // Another page's pick waits on.
    tell({ kind: 'picked', id: 'q', ask: 2, picked: PAY })
    expect(await other).toEqual(PAY)
  })
})

describe('the pages live', () => {
  test('the pages live are those opened and not closed, in the order opened', () => {
    const { pages, tell } = fakeShell()
    pages.open('a', 'https://a.test/')
    pages.open('b', 'https://b.test/')
    pages.open('a', 'https://a.test/again')
    tell({ kind: 'state', id: 'stray', state: STATE })
    expect(pages.live()).toEqual(['a', 'b'])
    pages.close('a')
    tell({ kind: 'state', id: 'a', state: STATE })
    expect(pages.live()).toEqual(['b'])
    const heard: PageState[] = []
    const stop = pages.follow('a', (state) => heard.push(state))
    expect(heard).toEqual([])
    stop()
  })
})

test('a file a page led to is offered beside it, until the page moves on', () => {
  const { pages, tell } = fakeShell()
  const heard: PageState[] = []
  pages.open('p', STATE.url)
  pages.follow('p', (state) => heard.push(state))
  tell({ kind: 'state', id: 'p', state: STATE })
  const offer = { url: 'https://example.com/a.zip', name: 'a.zip' }
  tell({ kind: 'file', id: 'p', ...offer })
  expect(heard.at(-1)).toEqual({ ...STATE, offer })
  tell({ kind: 'state', id: 'p', state: { ...STATE, title: 'Example, renamed' } })
  expect(heard.at(-1)?.offer).toEqual(offer)
  tell({ kind: 'state', id: 'p', state: { ...STATE, epoch: 'a1b2-4' } })
  expect(heard.at(-1)?.offer).toBeUndefined()
})

test('a page is placed with what the ui has over it, and says where its element stands', () => {
  const { pages, asked, tell } = fakeShell()
  const place = {
    x: 1,
    y: 2,
    width: 800,
    height: 600,
    still: false,
    dim: false,
    cuts: [{ x: 10, y: 20, width: 300, height: 90, radius: 14 }],
  }
  pages.place('p', place, 7)
  expect(asked).toEqual([{ command: 'page_place', args: { id: 'p', place, revision: 7 } }])
  const stood: unknown[] = []
  const at = { on: '#pay', box: { x: 1, y: 2, width: 3, height: 4 }, width: 800 }
  const stop = pages.over?.stands('p', (now) => stood.push(now))
  tell({ kind: 'stands', id: 'p', ...at })
  tell({ kind: 'stands', id: 'q', ...at })
  stop?.()
  tell({ kind: 'stands', id: 'p', ...at, box: null })
  expect(stood).toEqual([at])
  // A shell that cuts nothing says so: the page is hidden under a menu, the note at its foot.
  expect(fakeShell([], false).pages.over).toBeUndefined()
})

test('a page of the internet opens no server of the computer on its own word', () => {
  const { pages, tell, tabs } = fakeShell()
  pages.open('p', STATE.url)
  const local = 'http://localhost:2375/containers'
  tell({ kind: 'new', id: 'p', url: local })
  tell({ kind: 'state', id: 'p', state: { ...STATE, url: 'http://localhost:3000/' } })
  tell({ kind: 'new', id: 'p', url: local })
  expect(tabs).toEqual([`asked ${local}`, `p ${local}`])
})
