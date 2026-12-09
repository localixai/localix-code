/**
 * The event center's pure logic: a progress bar's steps never go back and add up to the share
 * reached, an event is told once (and a retry's progress makes its failure news again), and what
 * an agent holds for the person while no chat is on screen: its questions, the turns that ended,
 * nothing once the chat is shown, and no turn "ending" because the daemon went away.
 */
import { describe, expect, test } from 'bun:test'

import * as fc from 'fast-check'

import type { StatusView } from '../src/api.ts'
import type { CenterEvent } from '../src/center.ts'
import { attentionOf, hold, increment, NOTHING_HELD, once, shareOf } from '../src/center.ts'

const status = (change: Partial<StatusView> = {}): StatusView => ({
  phase: 'ready',
  settled: false,
  running: 0,
  waiting: 0,
  background: 0,
  limit: null,
  plans: [],
  ...change,
})

const event = (kind: 'progress' | 'failed', id = 'install'): CenterEvent =>
  kind === 'progress'
    ? { kind, id, title: 'Installing', detail: null, share: null, cancellable: true, actions: [] }
    : { kind, id, level: 'error', title: 'Failed', detail: null, actions: [] }

describe('a progress share', () => {
  test('is a whole number from 0 to 100, and no number is 0', () => {
    expect([shareOf(-5), shareOf(41.6), shareOf(250), shareOf(Number.NaN)]).toEqual([0, 42, 100, 0])
  })

  test('moves by what is new: forward only, nothing for work with no share', () => {
    expect(increment(null, 20)).toBe(20)
    expect(increment(20, 50)).toBe(30)
    expect(increment(50, 30)).toBe(0)
    expect(increment(50, null)).toBe(0)
  })

  test('steps add up to the highest share reached (property)', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 100 })), (shares) => {
        let last: number | null = null
        let total = 0
        for (const share of shares) {
          total += increment(last, share)
          last = Math.max(last ?? 0, share)
        }
        expect(total).toBe(Math.max(0, ...shares))
      }),
    )
  })
})

describe('one notification per event', () => {
  test('a failure shows once, however often it is told', () => {
    const first = once(new Set(), event('failed'))
    const again = once(first.seen, event('failed'))
    expect([first.show, again.show]).toEqual([true, false])
  })

  test('another event shows, and a new run of the same work makes its failure news again', () => {
    const failed = once(new Set(), event('failed'))
    expect(once(failed.seen, event('failed', 'other')).show).toBe(true)
    const retried = once(failed.seen, event('progress'))
    expect(retried.show).toBe(true)
    expect(once(retried.seen, event('failed')).show).toBe(true)
  })
})

describe('what waits for the person', () => {
  test('a question open while the chat is hidden is held, and gone once the chat is shown', () => {
    const asked = hold(NOTHING_HELD, status({ running: 1 }), status({ waiting: 1 }), false)
    expect(asked).toEqual({ asks: 1, finished: 0 })
    expect(attentionOf(asked)?.title).toBe('1 question waits for you')
    expect(hold(asked, status({ waiting: 1 }), status({ waiting: 1 }), true)).toEqual(NOTHING_HELD)
  })

  test('a turn that ended while the chat is hidden is counted, and the count adds up', () => {
    const one = hold(NOTHING_HELD, status({ running: 2 }), status({ running: 1 }), false)
    const two = hold(one, status({ running: 1 }), status({}), false)
    expect(two).toEqual({ asks: 0, finished: 2 })
    expect(attentionOf(two)).toMatchObject({ count: 2, title: '2 agents finished' })
  })

  test('an answered question is a turn running again, not one that ended', () => {
    const held = hold(NOTHING_HELD, status({ waiting: 1 }), status({ running: 1 }), false)
    expect(held).toEqual(NOTHING_HELD)
  })

  test('a daemon that went away ends no turn', () => {
    const next = status({ phase: 'stopped' })
    expect(hold(NOTHING_HELD, status({ running: 2 }), next, false)).toEqual(NOTHING_HELD)
    expect(attentionOf(NOTHING_HELD)).toBeNull()
  })

  test('questions and finished turns are said together', () => {
    const held = { asks: 2, finished: 1 }
    expect(attentionOf(held)?.title).toBe('2 questions wait for you · 1 agent finished')
  })
})
