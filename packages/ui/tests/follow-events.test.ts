/**
 * What a host that speaks outside the window hears (the system's notices on macOS, Android and
 * browser, and the Dock's count): urgent Event Center events plus completed replies, told at the
 * start and again only when the active notice keys change, retracting when the user focuses the
 * chat.
 */
import { expect, test } from 'bun:test'

import type { Intent, NotificationMode, Phase, Route, SessionRow } from '@localix-code/contracts'
import { DEFAULT_SETTINGS, sessionId } from '@localix-code/contracts'

import { showToast, toastNow } from '../src/toast/store.ts'
import { glanceOf } from '../src/workspace/notice-glance.ts'
import type { PageStore } from '../src/page/store.ts'
import { createPageStore } from '../src/page/store.ts'
import type { NoticeTeller, WaitingNotice } from '../src/workspace/follow-events.ts'
import { followEvents } from '../src/workspace/follow-events.ts'
import type { NoticePress } from '../src/workspace/notice-answers.ts'
import { MIN_REPLY_MS } from '../src/workspace/notification-policy.ts'

/** A host whose notices only lead back. */
const told = (tell: NoticeTeller['tell']): NoticeTeller => ({ tell, answered: null, working: null })

/** A page whose chats, route, phase, and settings are driven by the test. */
function pageWith(initial?: { readonly phase?: Phase; readonly notifications?: NotificationMode }) {
  const posted: Intent[] = []
  const real = createPageStore({
    post: (intent) => posted.push(intent),
    saved: null,
    save: () => undefined,
  })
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
    posted,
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
  const stop = followEvents(
    store,
    told((now) => heard.push(now)),
  )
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
  const stop = followEvents(
    store,
    told((now) => heard.push(now)),
    {
      now: () => time,
      isFocused: () => focused,
      watchFocus: (changed) => {
        focusListeners.add(changed)
        return () => focusListeners.delete(changed)
      },
    },
  )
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
  const stop = followEvents(
    store,
    told((now) => heard.push(now)),
  )
  set([row('s1', 'waiting')])
  expect(heard.at(-1)?.map((n) => n.key)).toEqual(['chat:s1:ask'])
  setNotifications('off')
  expect(heard.at(-1)).toEqual([])
  setNotifications('waiting')
  expect(heard.at(-1)?.map((n) => n.key)).toEqual(['chat:s1:ask'])
  stop()
})

test('a host that takes answers is given them, and what was not answered is told again', () => {
  const { store, set, setPhase } = pageWith({ phase: 'ready' })
  const heard: (readonly WaitingNotice[])[] = []
  let press: ((told: NoticePress) => void) | null = null
  const teller: NoticeTeller = {
    tell: (now) => heard.push(now),
    answered: (listen) => {
      press = listen
      return () => {
        press = null
      }
    },
    working: (work) => worked.push(work?.title ?? null),
  }
  const worked: (string | null)[] = []
  let time = 0
  const stop = followEvents(store, teller, { now: () => time, isFocused: () => false })
  set([row('s1', 'running')])
  time = MIN_REPLY_MS
  set([row('s1', 'idle')])
  expect(heard.at(-1)?.[0]?.answers).toEqual(['reply'])
  // The page holds no question of this chat: its notice leads there and offers no answer.
  set([row('s1', 'waiting')])
  expect(heard.at(-1)?.[0]?.answers).toBeUndefined()
  setPhase('ready')
  const before = heard.length
  expect(press).not.toBeNull()
  stop()
  expect(press).toBeNull()
  expect(heard).toHaveLength(before)
  // At work, done, waiting, and let go with the page.
  expect(worked).toEqual(['Fix the cart', null, 'Fix the cart', null])
})

test('a chat that asks while the person is away is opened once, so its notice can say what it asks', () => {
  const { store, set, posted } = pageWith({ phase: 'ready' })
  let focused = true
  const teller: NoticeTeller = { ...told(() => undefined), answered: () => () => undefined }
  const stop = followEvents(store, teller, {
    isFocused: () => focused,
    watchFocus: () => () => undefined,
  })
  set([row('s1', 'waiting')])
  expect(posted).toEqual([])
  focused = false
  set([row('s1', 'waiting')])
  set([row('s1', 'waiting'), row('s2', 'running')])
  expect(posted).toEqual([{ type: 'session.open', id: row('s1', 'idle').id }])
  stop()
})

test('another chat that asks is said over the window, and no longer once it is answered', () => {
  const { store, set } = pageWith({ phase: 'ready' })
  const stop = followEvents(
    store,
    told(() => undefined),
    {
      isFocused: () => true,
      watchFocus: () => () => undefined,
    },
  )
  set([row('s1', 'waiting')])
  expect(toastNow()).toMatchObject({ look: 'waits', action: { label: 'View' } })
  // Answered in its chat, or on the phone.
  set([row('s1', 'running')])
  expect(toastNow()).toBeNull()
  // Another toast that came meanwhile is not the question's to close.
  set([row('s1', 'waiting')])
  showToast('Copied')
  set([row('s1', 'running')])
  expect(toastNow()?.text).toBe('Copied')
  stop()
})

test('a long command is one line of the toast, with the home folder short', () => {
  const body =
    'Run command?\nrm -rf /Users/ana/Library/Caches/bun /Users/ana/Library/Caches/pip\ncommand: /bin/zsh -lc …'
  expect(glanceOf(body, '/Users/ana')).toEqual({
    detail: 'Run command?',
    glance: 'rm -rf ~/Library/Caches/bun ~/Library/Caches/pip',
  })
  expect(glanceOf('Needs an answer', null)).toEqual({ detail: 'Needs an answer', glance: '' })
})
