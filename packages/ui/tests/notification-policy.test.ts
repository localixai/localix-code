/**
 * Notification policy rules: baseline anti-storm, completed reply detection, active-chat
 * suppression, minimum turn duration, per-session cooldown, auto-retraction on visit/new turn/
 * deletion, notification modes (`all`, `waiting`, `off`), and reply key parsing.
 */
import { expect, test } from 'bun:test'

import type { NotificationMode, Phase, SessionRow, ViewState } from '@localix-code/contracts'
import { DEFAULT_SETTINGS, sessionId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { chatKey } from '../src/workspace/event-kinds.ts'
import {
  COOLDOWN_MS,
  MIN_REPLY_MS,
  NotificationTracker,
  replySessionOf,
} from '../src/workspace/notification-policy.ts'

function row(
  raw: string,
  turn: SessionRow['turn'],
  extra?: Partial<Pick<SessionRow, 'title' | 'cwd' | 'stopReason'>>,
): SessionRow {
  const id = sessionId(raw)
  if (id === null) throw new Error(raw)
  return {
    id,
    title: extra?.title ?? 'Fix the cart',
    cwd: extra?.cwd ?? '/w/shop',
    harness: null,
    turn,
    updatedAt: 1,
    orderAt: 0,
    createdAt: null,
    ...(extra?.stopReason === undefined ? {} : { stopReason: extra.stopReason }),
  }
}

function viewWith(parts: {
  readonly phase?: Phase
  readonly recovering?: boolean
  readonly sessions?: readonly SessionRow[]
  readonly notifications?: NotificationMode
}): ViewState {
  const connection =
    parts.recovering === undefined
      ? { ...EMPTY_STATE.connection, phase: parts.phase ?? 'ready' }
      : { ...EMPTY_STATE.connection, phase: parts.phase ?? 'ready', recovering: parts.recovering }
  return {
    ...EMPTY_STATE,
    connection,
    sessions: parts.sessions ?? [],
    settings: { ...DEFAULT_SETTINGS, notifications: parts.notifications ?? 'all' },
  }
}

const snap = (
  sessions: readonly SessionRow[],
  opts?: {
    readonly phase?: Phase
    readonly recovering?: boolean
    readonly notifications?: NotificationMode
    readonly activeSession?: string | null
    readonly focused?: boolean
  },
) => ({
  view: viewWith({
    sessions,
    ...(opts?.phase !== undefined ? { phase: opts.phase } : {}),
    ...(opts?.recovering !== undefined ? { recovering: opts.recovering } : {}),
    ...(opts?.notifications !== undefined ? { notifications: opts.notifications } : {}),
  }),
  activeSession: opts?.activeSession ?? null,
  focused: opts?.focused ?? false,
})

test('reply key parsing round-trips valid keys and rejects unrelated or empty keys', () => {
  expect(chatKey('s-1', 'reply')).toBe('chat:s-1:reply')
  expect(replySessionOf('chat:s-1:reply')).toBe(sessionId('s-1'))
  expect(replySessionOf('chat:s-1:ask')).toBeNull()
  expect(replySessionOf('chat::reply')).toBeNull()
  expect(replySessionOf('terminal:t1:said')).toBeNull()
})

test('baseline and reconnect never fire reply notices for pre-existing idle sessions', () => {
  let time = 10_000
  const tracker = new NotificationTracker(() => time)
  expect(tracker.update(snap([row('s1', 'idle'), row('s2', 'idle')]))).toEqual([])
  tracker.update(snap([row('s1', 'running')]))
  time += MIN_REPLY_MS + 1_000
  expect(tracker.update(snap([row('s1', 'idle')], { phase: 'starting' }))).toEqual([])
  expect(tracker.update(snap([row('s1', 'idle')], { phase: 'ready' }))).toEqual([])
})

test('re-baselines silently while recovering so catch-up never triggers a storm', () => {
  let time = 10_000
  const tracker = new NotificationTracker(() => time)
  tracker.update(snap([row('s1', 'running')]))
  time += MIN_REPLY_MS + 500
  expect(tracker.update(snap([row('s1', 'running')], { recovering: true }))).toEqual([])
  expect(tracker.update(snap([row('s1', 'idle')], { recovering: false }))).toEqual([])
})

test('a session already running at baseline counts as long enough when it finishes', () => {
  let time = 10_000
  const tracker = new NotificationTracker(() => time)
  expect(tracker.update(snap([row('s1', 'running')]))).toEqual([])
  time += 200
  expect(tracker.update(snap([row('s1', 'idle')]))).toEqual([
    {
      key: 'chat:s1:reply',
      title: 'Fix the cart',
      body: 'Finished replying · shop',
      category: 'reply',
      group: 'chat:s1',
    },
  ])
})

/** What is told of a long turn that ended for `stopReason`, in a chat titled `title`. */
function toldOfEnd(stopReason: string, title = 'Fix the cart') {
  let time = 10_000
  const tracker = new NotificationTracker(() => time)
  tracker.update(snap([row('s1', 'running')]))
  time += MIN_REPLY_MS
  const ended = { ...snap([row('s1', 'idle', { stopReason, title })]), answers: true }
  return tracker.update(ended).map((each) => [each.title, each.body, each.category, each.answers])
}

const told = (body: string, category: string) => [
  ['Fix the cart', body, category, ['reply' as const]],
]

test('a turn that did not finish says why it ended, and still takes a reply', () => {
  expect(toldOfEnd('end_turn')).toEqual(told('Finished replying · shop', 'reply'))
  expect(toldOfEnd('error')).toEqual(told('Stopped with an error · shop', 'error'))
  expect(toldOfEnd('max_tokens')).toEqual(told('Stopped at the output limit · shop', 'reply'))
  expect(toldOfEnd('max_turn_requests')).toEqual(told('Stopped at the turn limit · shop', 'reply'))
  expect(toldOfEnd('refusal')).toEqual(told('The agent declined to go on · shop', 'reply'))
  expect(toldOfEnd('error', ' ')[0]?.[0]).toBe('Untitled session')
})

test('a turn the person stopped, on any device, is not told', () => {
  expect(toldOfEnd('cancelled')).toEqual([])
})

test('suppresses turns shorter than MIN_REPLY_MS and notifies once long enough', () => {
  let time = 1_000
  const tracker = new NotificationTracker(() => time)
  tracker.update(snap([]))
  tracker.update(snap([row('s1', 'running')]))
  time += MIN_REPLY_MS - 1
  expect(tracker.update(snap([row('s1', 'idle')]))).toEqual([])

  const untitled = row('s2', 'running', { title: '   ', cwd: '/w/app' })
  tracker.update(snap([untitled]))
  time += MIN_REPLY_MS
  expect(tracker.update(snap([{ ...untitled, turn: 'idle' }]))).toEqual([
    {
      key: 'chat:s2:reply',
      title: 'Session finished',
      body: 'Finished replying · app',
      category: 'reply',
      group: 'chat:s2',
    },
  ])
})

test('preserves active duration across running -> waiting -> idle', () => {
  let time = 1_000
  const tracker = new NotificationTracker(() => time)
  tracker.update(snap([]))
  tracker.update(snap([row('s1', 'running')]))
  time += 2_000
  expect(tracker.update(snap([row('s1', 'waiting')])).map((n) => n.key)).toEqual(['chat:s1:ask'])
  time += 1_500
  expect(tracker.update(snap([row('s1', 'idle')])).map((n) => n.key)).toEqual(['chat:s1:reply'])
})

test('suppresses reply when viewing that chat focused, but notifies if unfocused or on another chat', () => {
  let time = 1_000
  const tracker = new NotificationTracker(() => time)
  tracker.update(snap([], { activeSession: 's1', focused: true }))

  tracker.update(snap([row('s1', 'running')], { activeSession: 's1', focused: true }))
  time += MIN_REPLY_MS
  expect(tracker.update(snap([row('s1', 'idle')], { activeSession: 's1', focused: true }))).toEqual(
    [],
  )

  tracker.update(snap([row('s1', 'running')], { activeSession: 's1', focused: false }))
  time += MIN_REPLY_MS
  expect(
    tracker
      .update(snap([row('s1', 'idle')], { activeSession: 's1', focused: false }))
      .map((n) => n.key),
  ).toEqual(['chat:s1:reply'])

  tracker.update(
    snap([row('s1', 'idle'), row('s3', 'running')], { activeSession: 's2', focused: true }),
  )
  time += MIN_REPLY_MS
  expect(
    tracker
      .update(snap([row('s1', 'idle'), row('s3', 'idle')], { activeSession: 's2', focused: true }))
      .map((n) => n.key),
  ).toEqual(['chat:s1:reply', 'chat:s3:reply'])
})

test('enforces per-session cooldown between repeated reply notices', () => {
  let time = 1_000
  const tracker = new NotificationTracker(() => time)
  tracker.update(snap([]))

  tracker.update(snap([row('s1', 'running')]))
  time += MIN_REPLY_MS
  expect(tracker.update(snap([row('s1', 'idle')])).map((n) => n.key)).toEqual(['chat:s1:reply'])

  time += 1_000
  tracker.update(snap([row('s1', 'running')]))
  time += MIN_REPLY_MS
  expect(tracker.update(snap([row('s1', 'idle')]))).toEqual([])

  time += COOLDOWN_MS
  tracker.update(snap([row('s1', 'running')]))
  time += MIN_REPLY_MS
  expect(tracker.update(snap([row('s1', 'idle')])).map((n) => n.key)).toEqual(['chat:s1:reply'])
})

test('auto-retracts reply notice when user focuses the chat, starts a new turn, or deletes the session', () => {
  let time = 1_000
  const tracker = new NotificationTracker(() => time)
  tracker.update(snap([row('s1', 'running'), row('s2', 'running'), row('s3', 'running')]))
  time += MIN_REPLY_MS
  const allIdle = [row('s1', 'idle'), row('s2', 'idle'), row('s3', 'idle')]
  expect(tracker.update(snap(allIdle)).map((n) => n.key)).toEqual([
    'chat:s1:reply',
    'chat:s2:reply',
    'chat:s3:reply',
  ])
  expect(
    tracker.update(snap(allIdle, { activeSession: 's1', focused: true })).map((n) => n.key),
  ).toEqual(['chat:s2:reply', 'chat:s3:reply'])
  expect(
    tracker
      .update(
        snap([row('s1', 'idle'), row('s2', 'running'), row('s3', 'idle')], {
          activeSession: 's1',
          focused: true,
        }),
      )
      .map((n) => n.key),
  ).toEqual(['chat:s3:reply'])
  expect(
    tracker.update(
      snap([row('s1', 'idle'), row('s2', 'running')], { activeSession: 's1', focused: true }),
    ),
  ).toEqual([])
})

test('filters urgent events and replies according to settings.notifications mode', () => {
  let time = 1_000
  const tracker = new NotificationTracker(() => time)
  tracker.update(snap([row('s1', 'running'), row('s2', 'waiting')]))
  time += MIN_REPLY_MS
  const sessions = [row('s1', 'idle'), row('s2', 'waiting')]

  expect(tracker.update(snap(sessions, { notifications: 'all' })).map((n) => n.key)).toEqual([
    'chat:s2:ask',
    'chat:s1:reply',
  ])
  expect(tracker.update(snap(sessions, { notifications: 'waiting' })).map((n) => n.key)).toEqual([
    'chat:s2:ask',
  ])
  expect(tracker.update(snap(sessions, { notifications: 'off' }))).toEqual([])
})

test('clears reply cooldown timestamps on disconnect so deleted sessions do not leak', () => {
  let time = 1_000
  const tracker = new NotificationTracker(() => time)
  tracker.update(snap([]))
  tracker.update(snap([row('s1', 'running')]))
  time += MIN_REPLY_MS
  expect(tracker.update(snap([row('s1', 'idle')])).map((n) => n.key)).toEqual(['chat:s1:reply'])

  // Disconnect clears cooldown state; reconnecting with the session already running notifies again
  // immediately when it finishes, even within COOLDOWN_MS.
  tracker.update(snap([], { phase: 'stopped' }))
  tracker.update(snap([row('s1', 'running')], { phase: 'ready' }))
  time += 500
  expect(tracker.update(snap([row('s1', 'idle')])).map((n) => n.key)).toEqual(['chat:s1:reply'])
})
