/**
 * What a chat's change says to the hand: nothing for what was there before the phone looked,
 * one cue as a reply starts, a tick for each step the agent takes, success when the turn ends,
 * a warning when it ends another way or the agent asks, nothing when the person stopped it.
 */
import { describe, expect, test } from 'bun:test'

import { cuesOf, type Seen } from '../src/lib/cues.ts'

const seen = (over: Partial<Seen> = {}): Seen => ({
  running: false,
  replies: 0,
  steps: 0,
  asks: 0,
  stop: null,
  base: 0,
  ...over,
})

describe('cuesOf', () => {
  test('a chat seen the first time says nothing, whatever it holds', () => {
    expect(cuesOf(undefined, seen({ replies: 4, steps: 9, running: true })).cues).toEqual([])
  })

  test('a reply that starts is one cue, and its next words none', () => {
    const sent = cuesOf(seen({ replies: 2, base: 2 }), seen({ running: true, replies: 2 }))
    expect(sent.cues).toEqual([])
    const first = cuesOf(sent.seen, seen({ running: true, replies: 3 }))
    expect(first.cues).toEqual(['reply'])
    expect(cuesOf(first.seen, seen({ running: true, replies: 4 })).cues).toEqual([])
  })

  test('an agent step plays nothing: the hand is not buzzed while the person only reads', () => {
    const before = seen({ running: true, steps: 1, base: 0 })
    expect(cuesOf(before, seen({ running: true, steps: 3 })).cues).toEqual([])
  })

  test('a turn that ends is success; stopped by the person, nothing; ended otherwise, a warning', () => {
    const running = seen({ running: true, replies: 1, base: 0 })
    expect(cuesOf(running, seen({ replies: 1, stop: 'end_turn' })).cues).toEqual(['done'])
    expect(cuesOf(running, seen({ replies: 1, stop: 'cancelled' })).cues).toEqual([])
    expect(cuesOf(running, seen({ replies: 1, stop: 'max_tokens' })).cues).toEqual(['stopped'])
  })

  test('a question from the agent is a warning', () => {
    const running = seen({ running: true })
    expect(cuesOf(running, seen({ running: true, asks: 1 })).cues).toEqual(['ask'])
  })
})
