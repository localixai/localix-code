/**
 * What a host that speaks outside the window hears (the system's notices, the Dock's count): the
 * Event Center's events that want the person, each as a notice reads it, told at the start and
 * again only when that list changes.
 */
import { expect, test } from 'bun:test'

import { sessionId } from '@localix-code/contracts'
import type { SessionRow } from '@localix-code/contracts'

import type { PageStore } from '../src/page/store.ts'
import { createPageStore } from '../src/page/store.ts'
import type { WaitingNotice } from '../src/workspace/follow-events.ts'
import { followEvents } from '../src/workspace/follow-events.ts'

/** A page whose chats are set by the test, telling its listeners as a store does. */
function pageWith() {
  const real = createPageStore({ post: () => undefined, saved: null, save: () => undefined })
  let sessions: readonly SessionRow[] = []
  const listeners = new Set<() => void>()
  const store: PageStore = {
    ...real,
    snapshot: () => ({ ...real.snapshot(), view: { ...real.snapshot().view, sessions } }),
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
  const set = (next: readonly SessionRow[]) => {
    sessions = next
    listeners.forEach((listener) => listener())
  }
  return { store, set }
}

const row = (raw: string, turn: SessionRow['turn']): SessionRow => {
  const id = sessionId(raw)
  if (id === null) throw new Error(raw)
  return {
    id,
    title: 'Fix the cart',
    cwd: '/w/shop',
    harness: null,
    turn,
    updatedAt: 1,
    origin: 'made',
  }
}

test('only what wants the person is told, as a notice reads it, and only when it changes', () => {
  const { store, set } = pageWith()
  const heard: (readonly WaitingNotice[])[] = []
  const stop = followEvents(store, (now) => heard.push(now))
  expect(heard).toEqual([[]])
  set([row('s1', 'running')])
  expect(heard).toHaveLength(1)
  set([row('s1', 'waiting')])
  expect(heard.at(-1)).toEqual([
    { key: 'chat:s1:ask', title: 'Fix the cart', body: 'The Agent Asks You · shop' },
  ])
  set([row('s1', 'waiting')])
  expect(heard).toHaveLength(2)
  set([row('s1', 'idle')])
  expect(heard.at(-1)).toEqual([])
  stop()
  set([row('s1', 'waiting')])
  expect(heard).toHaveLength(3)
})
