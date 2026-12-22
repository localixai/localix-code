/**
 * The chats the app's icon offers: the project's own, titled, the last written first, at most
 * three; told once the list is whole and only when what is shown of them changes.
 */
import { expect, test } from 'bun:test'

import type { SessionRow, ViewState } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { createPageStore } from '../src/page/store.ts'
import type { PageStore } from '../src/page/store.ts'
import { followRecents, recentChats } from '../src/workspace/recent-chats.ts'

const row = (id: string, orderAt: number, title = `Chat ${id}`, cwd = '/w/shop'): SessionRow =>
  ({ id, title, cwd, orderAt, updatedAt: 0, turn: 'idle', harness: null }) as unknown as SessionRow

const viewOf = (sessions: readonly SessionRow[], listing = 'complete'): ViewState =>
  ({
    ...EMPTY_STATE,
    listing,
    sessions,
    workspace: { ...EMPTY_STATE.workspace, folders: [{ path: '/w/shop', name: 'shop' }] },
  }) as unknown as ViewState

const ROWS = [row('a', 1), row('b', 4), row('c', 3, '  '), row('d', 5, 'Else', '/w/other')]

test("the project's titled chats, the last written first", () => {
  expect(recentChats(viewOf(ROWS)).map((each) => String(each.id))).toEqual(['b', 'a'])
  const many = [1, 2, 3, 4, 5].map((at) => row(`${at}`, at))
  expect(recentChats(viewOf(many)).map((each) => each.title)).toEqual([
    'Chat 5',
    'Chat 4',
    'Chat 3',
  ])
})

test('told when the list is whole, and again only when what is shown changes', () => {
  const real = createPageStore({ post: () => undefined, saved: null, save: () => undefined })
  let view = viewOf([], 'loading')
  const listeners = new Set<() => void>()
  const store: PageStore = {
    ...real,
    snapshot: () => ({ ...real.snapshot(), view }),
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
  const set = (next: ViewState) => {
    view = next
    for (const listener of listeners) listener()
  }
  const told: string[][] = []
  const stop = followRecents(store, (now) => told.push(now.map((each) => each.title)))
  expect(told).toEqual([])
  set(viewOf(ROWS))
  set(viewOf(ROWS.map((each) => ({ ...each, turn: 'running' as const }))))
  expect(told).toEqual([['Chat b', 'Chat a']])
  set(viewOf([]))
  expect(told.at(-1)).toEqual([])
  stop()
  expect(listeners.size).toBe(0)
})
