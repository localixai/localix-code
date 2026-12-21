/**
 * What a host that speaks outside the window hears (the system's notices on macOS, Android and
 * browser, and the Dock's count): urgent Event Center events plus completed replies, told at the
 * start and again only when the active notice keys change, retracting when the user focuses the
 * chat.
 */
import { expect, test } from 'bun:test'

import type { NotificationMode, Phase, Route, SessionRow } from '@localix-code/contracts'
import { DEFAULT_SETTINGS, sessionId } from '@localix-code/contracts'

import type { PageStore } from '../src/page/store.ts'
import { createPageStore } from '../src/page/store.ts'
import type { WaitingNotice } from '../src/workspace/follow-events.ts'
import { followEvents } from '../src/workspace/follow-events.ts'
import { MIN_REPLY_MS } from '../src/workspace/notification-policy.ts'

/** A page whose chats, route, phase, and settings are driven by the test. */
function pageWith(initial?: { readonly phase?: Phase; readonly notifications?: NotificationMode }) {
  const real = createPageStore({ post: () => undefined, saved: null, save: () => undefined })
  let sessions: readonly SessionRow[] = []
  let phase: Phase = initial?.phase ?? 'starting'
  let notifications: NotificationMode = initial?.notifications ?? DEFAULT_SETTINGS.notifications
  let route: Route = { kind: 'home' }
  const listeners = new Set<() => void>()
  const emit = () => listeners.forEach((listener) => listener())
  const store: PageStore = {
    ...real,
    snapshot: () => {
      const base = real.snapshot()
      return {
        ...base,
        route,
        view: {
          ...base.view,
          connection: { ...base.view.connection, phase },
          sessions,
          settings: { ...base.view.settings, notifications },
        },
      }
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
  return {
    store,
    set: (next: readonly SessionRow[]) => {
      sessions = next
      emit()
    },
    setPhase: (next: Phase) => {
      phase = next
      emit()
    },
    setRoute: (next: Route) => {
      route = next
      emit()
    },
    setNotifications: (next: NotificationMode) => {
      notifications = next
      emit()
    },
  }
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
    orderAt: 0,
    createdAt: null,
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
    {
      key: 'chat:s1:ask',
      title: 'Fix the cart',
      body: 'The Agent Asks You · shop',
      category: 'ask',
      group: 'chat:s1',
    },
  ])
  set([row('s1', 'waiting')])
  expect(heard).toHaveLength(2)
  set([row('s1', 'idle')])
  expect(heard.at(-1)).toEqual([])
  stop()
  set([row('s1', 'waiting')])
  expect(heard).toHaveLength(3)
})

test('emits completed reply notices while away and auto-retracts when focusing that chat', () => {
  const { store, set, setRoute } = pageWith({ phase: 'ready' })
  let time = 1_000
  let focused = false
  const focusListeners = new Set<() => void>()
  const heard: (readonly WaitingNotice[])[] = []
  const stop = followEvents(store, (now) => heard.push(now), {
    now: () => time,
    isFocused: () => focused,
    watchFocus: (changed) => {
      focusListeners.add(changed)
      return () => focusListeners.delete(changed)
    },
  })
  const id = sessionId('s1')
  if (id === null) throw new Error('s1')
  setRoute({ kind: 'session', session: id })
  set([row('s1', 'running')])
  time += MIN_REPLY_MS
  set([row('s1', 'idle')])
  expect(heard.at(-1)).toEqual([
    {
      key: 'chat:s1:reply',
      title: 'Fix the cart',
      body: 'Finished replying · shop',
      category: 'reply',
      group: 'chat:s1',
    },
  ])
  // Returning focus to the window viewing s1 retracts the reply notice immediately.
  focused = true
  focusListeners.forEach((listener) => listener())
  expect(heard.at(-1)).toEqual([])
  stop()
})

test('respects settings.notifications changes dynamically', () => {
  const { store, set, setNotifications } = pageWith({ phase: 'ready' })
  const heard: (readonly WaitingNotice[])[] = []
  const stop = followEvents(store, (now) => heard.push(now))
  set([row('s1', 'waiting')])
  expect(heard.at(-1)?.map((n) => n.key)).toEqual(['chat:s1:ask'])
  setNotifications('off')
  expect(heard.at(-1)).toEqual([])
  setNotifications('waiting')
  expect(heard.at(-1)?.map((n) => n.key)).toEqual(['chat:s1:ask'])
  stop()
})
