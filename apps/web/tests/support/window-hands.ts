/**
 * The agent's hands in the window's own pages over fake pages and a fake probe, for their tests: the
 * window draws each page tab of a chat as it comes, and what the probe was asked is recorded.
 */
import type { WebPages } from '@localix-code/ui'
import { createDocsStore, pageOf } from '@localix-code/ui'

import { windowPages } from '../../src/host/hands/window-hands.ts'
import type { PageProbes } from '../../src/host/platform/port.ts'
import { fakePages } from './pages.ts'

const SNAPSHOT = {
  epoch: '1',
  url: 'http://localhost:3000/',
  title: 'Shop',
  outline: '- button "Pay" [ref=e1]',
  elements: [{ ref: 'e1', role: 'button', name: 'Pay' }],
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
export const drawn = { chats: ['chat-1', 'chat-2', 'c'], ids: new Set<string>() }

/** The window's hands over fake pages. `held` answers a call of the probe's in its own time, null
 *  where it is answered at once; a stop of its page ends it, as the shell's link does. */
export function rig(held: (page: string, name: string) => Promise<unknown> | null = () => null) {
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
  const waits = new Map<string, Set<(error: Error) => void>>()
  const orStopped = (page: string, work: Promise<unknown>) => {
    const { promise, reject } = Promise.withResolvers<never>()
    waits.set(page, (waits.get(page) ?? new Set()).add(reject))
    return Promise.race([work, promise])
  }
  const probes: PageProbes = {
    call: async (page, name, args) => {
      asked.push(`${page} ${name} ${JSON.stringify(args)}`)
      const own = held(page, name)
      if (own !== null) return orStopped(page, own)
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
    stop: (page, why) => {
      for (const fail of waits.get(page) ?? []) fail(new Error(why))
    },
  }
  const window = windowPages({ docs, pages, probes })
  const pageIds = (chat: string) =>
    docs.get(chat).docs.flatMap((doc) => {
      const page = pageOf(doc)
      return page === null ? [] : [page.id]
    })
  return { window, docs, pages, probes, opened, went, tell, asked, pageIds }
}

/** An answer's words. */
export const text = (answer: unknown): string =>
  typeof answer === 'string' ? answer : (answer as { text: string }).text
