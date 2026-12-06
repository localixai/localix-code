/**
 * Where one agent's sign-in stands, the same for every agent and every place it opens from: before
 * the person picks a way, while the agent asks them something (a link, a key), while they finish
 * (in the browser, or in its sign-in program on this phone), signed in, or failed with why.
 */
import { expect, test } from 'bun:test'

import type { Ask } from '@localix-code/contracts'

import type { Facts } from '../src/signin-stage.ts'
import { stageOf } from '../src/signin-stage.ts'

const at = (over: Partial<Facts>) =>
  stageOf({
    started: false,
    signed: 'unauthenticated',
    failed: null,
    asking: null,
    ran: false,
    run: undefined,
    ...over,
  })

/** A sign-in program run on this phone, as it stands. */
const run = (lines: string[], ended: boolean | null) =>
  at({ started: true, ran: true, run: { lines, ended } })

const LINK = { kind: 'link', id: 'e-1', message: 'Sign in', url: 'https://x.test' } as Ask

test('not started, then waiting, then done once the agent says it is signed in', () => {
  expect(at({})).toEqual({ at: 'start' })
  expect(at({ started: true })).toEqual({ at: 'waiting' })
  expect(at({ started: true, signed: 'authenticated' })).toEqual({ at: 'done' })
  // Signed in already: there is nothing to start.
  expect(at({ signed: 'authenticated' })).toEqual({ at: 'done' })
})

test('what the agent asks comes first, whatever else is known', () => {
  expect(at({ started: true, asking: LINK })).toEqual({ at: 'asking', ask: LINK })
  expect(at({ asking: LINK, failed: 'old' })).toEqual({ at: 'asking', ask: LINK })
})

test('a sign-in program run on this phone says how it ended', () => {
  expect(run(['Opening browser…'], null)).toEqual({ at: 'waiting' })
  expect(run(['Login successful.'], true)).toEqual({ at: 'done' })
  expect(run(['', 'Invalid code', ''], false)).toEqual({ at: 'failed', why: 'Invalid code' })
  expect(run([], false)).toEqual({
    at: 'failed',
    why: 'The sign-in ended before it finished.',
  })
})

test('a sign-in through localixd that failed says why', () => {
  expect(at({ started: true, failed: 'The sign-in was declined' })).toEqual({
    at: 'failed',
    why: 'The sign-in was declined',
  })
})

test('a sign-in program just taken waits for its run, not for what failed before', () => {
  // The failure of an earlier try through localixd is not this program's.
  expect(at({ started: true, ran: true, failed: 'Authentication required' })).toEqual({
    at: 'waiting',
  })
})
