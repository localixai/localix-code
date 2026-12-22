/**
 * What the agents do now, for a phone's lock screen: the one chat at work by its title and its
 * plan's step, several by their number, and nothing once they stop, the link is gone or the
 * person wants no notifications.
 */
import { expect, test } from 'bun:test'

import type { SessionRow, ViewState } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { workNow } from '../src/workspace/work-notice.ts'

const row = (raw: string, turn: SessionRow['turn'], title = 'Fix the cart'): SessionRow =>
  ({ id: sessionId(raw), title, cwd: '/w/shop', turn }) as SessionRow

const view = (
  sessions: readonly SessionRow[],
  at: { phase?: string; mode?: string; plan?: readonly string[] } = {},
): ViewState =>
  ({
    ...EMPTY_STATE,
    connection: { ...EMPTY_STATE.connection, phase: at.phase ?? 'ready' },
    settings: { ...EMPTY_STATE.settings, notifications: at.mode ?? 'all' },
    sessions,
    open: at.plan
      ? { s1: { plan: at.plan.map((status, n) => ({ text: `Step ${n + 1}`, status })) } }
      : {},
  }) as unknown as ViewState

test('one chat at work is told by its title and where it works', () => {
  expect(workNow(view([row('s1', 'running'), row('s2', 'idle')]))).toEqual({
    title: 'Fix the cart',
    detail: 'Working · shop',
    steps: null,
  })
})

test('a plan says the step it is on and how many are done', () => {
  const plan = ['completed', 'in_progress', 'pending']
  expect(workNow(view([row('s1', 'running')], { plan }))).toEqual({
    title: 'Fix the cart',
    detail: 'Step 2',
    steps: { done: 1, all: 3 },
  })
  expect(workNow(view([row('s1', 'waiting')], { plan }))?.detail).toBe('Waiting for you · shop')
  expect(workNow(view([row('s1', 'running')], { plan: ['in_progress'] }))?.steps).toBeNull()
})

test('several are told by their number', () => {
  expect(workNow(view([row('s1', 'running'), row('s2', 'waiting', '')]))).toEqual({
    title: '2 sessions at work',
    detail: 'Fix the cart, New session',
    steps: null,
  })
})

test('nothing is told with none at work, no link, or no notifications wanted', () => {
  expect(workNow(view([row('s1', 'idle')]))).toBeNull()
  expect(workNow(view([row('s1', 'running')], { phase: 'failed' }))).toBeNull()
  expect(workNow(view([row('s1', 'running')], { mode: 'off' }))).toBeNull()
})
