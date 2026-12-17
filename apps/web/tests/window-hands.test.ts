/**
 * The agent's hands in the window's own pages (`hands/window-hands.ts`), over fake pages and a
 * fake probe: a page the agent opens is a page tab of its chat's session alone, started at the
 * address and followed to its load; it reads and acts through the probe, its tab is listed as the
 * window's browser, a picture is cropped to an element the probe locates, and closing it closes
 * its tab.
 */
import { describe, expect, test } from 'bun:test'

import type { PageState, WebPages } from '@localix-code/ui'
import { createDocsStore, createPageStore, pageOf } from '@localix-code/ui'

import { agentWindow } from '../src/host/agent-window.ts'
import { windowPages } from '../src/host/hands/window-hands.ts'
import type { PageProbes } from '../src/host/platform/port.ts'

const SNAPSHOT = {
  epoch: '1',
  url: 'http://localhost:3000/',
  title: 'Shop',
  outline: '- button "Pay" [ref=e1]',
  elements: [{ ref: 'e1', role: 'button', name: 'Pay' }],
}

/** Pages that load an address at once, telling each follower its load. */
function fakePages() {
  const states = new Map<string, PageState>()
  const followers = new Map<string, Set<(state: PageState) => void>>()
  const opened: string[] = []
  const went: string[] = []
  const tell = (id: string, state: PageState) => {
    states.set(id, state)
    for (const heard of followers.get(id) ?? []) heard(state)
  }
  // Each committed load is a new epoch, as the shell names them (`epoch.rs`).
  let loads = 0
  const load = (id: string, url: string) => {
    loads += 1
    const epoch = `e-${loads}`
    const base = { title: 'Shop', back: false, forward: false, failed: null }
    queueMicrotask(() => tell(id, { ...base, url, loading: true, epoch }))
    queueMicrotask(() => tell(id, { ...base, url, loading: false, epoch }))
  }
  const pages: WebPages = {
    open: (id, url) => {
      opened.push(`${id} ${url}`)
      states.set(id, {
        url,
        title: '',
        loading: true,
        back: false,
        forward: false,
        failed: null,
        epoch: null,
      })
      load(id, url)
    },
    close: () => undefined,
    place: () => undefined,
    go: (id, to) => {
      if (typeof to === 'object') {
        went.push(`${id} ${to.url}`)
        load(id, to.url)
      }
    },
    follow: (id, heard) => {
      const own = followers.get(id) ?? new Set()
      followers.set(id, own)
      own.add(heard)
      const now = states.get(id)
      if (now !== undefined) heard(now)
      return () => void own.delete(heard)
    },
    find: () => Promise.resolve({ at: 0, total: 0 }),
    size: () => undefined,
    pick: () => Promise.resolve(null),
    live: () => [...states.keys()],
  }
  return { pages, opened, went, tell }
}

/** The address page `id` shows now, as its last state told. */
function urlNow(pages: WebPages, id: string): string {
  let url = ''
  pages.follow(id, (state) => {
    url ||= state.url
  })()
  return url
}

/** The chats whose page tabs the window draws, and the pages it started. */
const drawn = { chats: ['chat-1', 'chat-2', 'c'], ids: new Set<string>() }

function rig() {
  drawn.ids.clear()
  const kept = new Map<string, string>()
  const docs = createDocsStore(
    { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => void kept.set(key, value) },
    'docs',
    () => undefined,
  )
  const { pages, opened, went, tell } = fakePages()
  // The window draws a new page tab as it comes, and its page starts at the tab's address, as
  // `WebDoc` does on mount.
  docs.subscribe(() => {
    for (const chat of drawn.chats)
      for (const doc of docs.get(chat).docs) {
        const page = pageOf(doc)
        if (page !== null && !drawn.ids.has(page.id)) {
          drawn.ids.add(page.id)
          pages.open(page.id, page.url)
        }
      }
  })
  const asked: string[] = []
  const probes: PageProbes = {
    call: async (page, name, args) => {
      asked.push(`${page} ${name} ${JSON.stringify(args)}`)
      if (name === 'snapshot') return { ...SNAPSHOT, url: urlNow(pages, page) }
      if (name === 'locate') return { x: 10, y: 20, width: 30, height: 40 }
      if (name === 'settle') return { navigating: false }
      return null
    },
    told: () => [],
    shoot: async (_page, rect) => ({
      picture: { data: rect === null ? 'whole' : `${rect.x},${rect.y}`, mimeType: 'image/jpeg' },
      width: 2,
      height: 1,
    }),
    stop: () => undefined,
  }
  const window = windowPages({ docs, pages, probes })
  const pageIds = (chat: string) =>
    docs.get(chat).docs.flatMap((doc) => {
      const page = pageOf(doc)
      return page === null ? [] : [page.id]
    })
  return { window, docs, pages, opened, went, tell, asked, pageIds }
}

const text = (answer: unknown): string =>
  typeof answer === 'string' ? answer : (answer as { text: string }).text

describe("the agent's hands in the window's pages", () => {
  test('a page opened is a tab of its chat alone, started at the address and read', async () => {
    const { window, opened, went, pageIds } = rig()
    const hands = window.hands('chat-1')
    const said = text(await hands.acts['open']?.({ action: 'open', url: 'localhost:3000' }))
    const [id] = pageIds('chat-1')
    expect(id).toBeDefined()
    expect(pageIds('chat-2')).toEqual([])
    // The new tab opens directly at the asked address and never calls pages.go redundantly.
    expect(opened).toEqual([`${id} http://localhost:3000`])
    expect(went).toEqual([])
    expect(said).toStartWith(`p:${id} (browser): Opened http://localhost:3000.`)
    expect(said).toContain('button "Pay"')
    expect(said).toContain('http://localhost:3000')
    expect(said).not.toContain('about:blank')
    expect(hands.owns(null)).toBe(true)
    expect(hands.owns(`p:${id}`)).toBe(true)
    expect(hands.tabs()).toEqual([
      { key: `p:${id}`, kind: 'browser, internal', shown: true, detail: 'Shop — localhost:3000' },
    ])
  })

  test('re-opening the same already-loaded URL returns without redundantly navigating', async () => {
    const { window, went, pageIds } = rig()
    const hands = window.hands('c')
    await hands.acts['open']?.({ action: 'open', url: 'localhost:3000' })
    const [id] = pageIds('c')
    const again = text(
      await hands.acts['open']?.({ action: 'open', tab: `p:${id}`, url: 'localhost:3000' }),
    )
    expect(again).toStartWith(`p:${id} (browser): Opened http://localhost:3000.`)
    expect(went).toEqual([])
  })

  test('a tab stuck loading about:blank does not block navigating to the requested URL', async () => {
    const { window, docs, tell, went } = rig()
    const hands = window.hands('c')
    // Simulate a pre-existing tab stuck in loading on about:blank (never commits an epoch).
    drawn.ids.add('stuck')
    docs.change('c', (now) => ({
      ...now,
      docs: [...now.docs, { kind: 'page', id: 'stuck', url: 'about:blank' }],
      front: 'p:stuck',
    }))
    tell('stuck', {
      url: 'about:blank',
      title: '',
      loading: true,
      back: false,
      forward: false,
      failed: null,
      epoch: null,
    })
    const said = text(
      await hands.acts['open']?.({ action: 'open', tab: 'p:stuck', url: 'localhost:3000' }),
    )
    expect(said).toStartWith('p:stuck (browser): Opened http://localhost:3000.')
    expect(went).toEqual(['stuck http://localhost:3000'])
  })
})

describe("acting in the window's pages and Chrome access", () => {
  test('an act goes through the probe on the snapshot the agent read', async () => {
    const { window, asked } = rig()
    const hands = window.hands('c')
    await hands.acts['open']?.({ action: 'open', url: 'localhost:3000' })
    const said = text(await hands.acts['interact']?.({ action: 'interact', click: 'e1' }))
    expect(said).toContain('Clicked e1')
    expect(asked.some((line) => line.includes(' act {"op":"click","ref":"e1","epoch":"1"}'))).toBe(
      true,
    )
  })

  test('an address in a page already open moves it, followed to its load', async () => {
    const { window, opened } = rig()
    const hands = window.hands('c')
    await hands.acts['open']?.({ action: 'open', url: 'localhost:3000' })
    const [tab] = hands.tabs()
    const said = text(
      await hands.acts['interact']?.({
        action: 'interact',
        tab: tab?.key,
        url: 'localhost:3000/cart',
      }),
    )
    expect(said).toContain('Opened http://localhost:3000/cart.')
    expect(opened).toHaveLength(1)
  })

  test('a picture is of the page, or cropped to the element the probe locates', async () => {
    const { window } = rig()
    const hands = window.hands('c')
    await hands.acts['open']?.({ action: 'open', url: 'localhost:3000' })
    const whole = await hands.acts['screenshot']?.({ action: 'screenshot' })
    expect(whole).toMatchObject({ images: [{ data: 'whole' }] })
    const cropped = await hands.acts['screenshot']?.({ action: 'screenshot', selector: '#pay' })
    expect(cropped).toMatchObject({ images: [{ data: '10,20' }] })
  })

  test('closing a page closes its tab', async () => {
    const { window, pageIds } = rig()
    const hands = window.hands('c')
    await hands.acts['open']?.({ action: 'open', url: 'localhost:3000' })
    const [tab] = hands.tabs()
    expect(text(await hands.acts['close']?.({ action: 'close', tab: tab?.key }))).toBe(
      `Closed ${tab?.key}.`,
    )
    expect(pageIds('c')).toEqual([])
    expect(hands.owns(null)).toBe(false)
  })

  test('a page no chat of this agent has is refused, naming those it has', async () => {
    const { window } = rig()
    const hands = window.hands('c')
    await hands.acts['open']?.({ action: 'open', url: 'localhost:3000' })
    const interact = hands.acts['interact']
    if (interact === undefined) throw new Error('no interact')
    const why = await interact({ action: 'interact', tab: 'p:other' }).then(
      () => 'no error',
      (error: unknown) => (error instanceof Error ? error.message : String(error)),
    )
    expect(why).toStartWith('there is no page `p:other` beside this chat')
  })

  test('agentWindow offers Chrome access even when the host has no internal pages', () => {
    const { docs } = rig()
    const store = createPageStore({ post: () => undefined, saved: null, save: () => undefined })
    const win = agentWindow({ store, docs, act: () => undefined }, null)
    try {
      expect(win.hands).toBeUndefined()
      expect(win.chrome).toBeDefined()
      expect(win.chrome?.()).toMatchObject({
        agentAccess: expect.any(Boolean),
        agentChrome: expect.any(Boolean),
      })
    } finally {
      win.release()
    }
  })
})
