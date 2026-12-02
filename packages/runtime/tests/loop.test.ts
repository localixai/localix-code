/**
 * The host's loop: events stepped in order, one at a time even when an effect feeds one back,
 * none lost before `start`, a failing handler reported without stopping the loop.
 */
import { describe, expect, test } from 'bun:test'

import type { Effect, HostEvent, Stepped } from '@localix-code/core'

import { createLoop } from '../src/loop.ts'

type Seen = readonly string[]
const step = (state: Seen, event: HostEvent): Stepped<Seen> => ({
  state: [...state, event.kind],
  effects: event.kind === 'spawned' ? [{ kind: 'spawn' }, { kind: 'kill' }] : [],
})

describe('createLoop', () => {
  test('an event fed by an effect is stepped after the current one', () => {
    const order: string[] = []
    const loop = createLoop<Seen>({
      step,
      run: (effect: Effect) => {
        order.push(effect.kind)
        if (effect.kind === 'spawn') loop.feed({ kind: 'due' })
      },
      clock: () => 0,
      onError: () => undefined,
    })
    loop.feed({ kind: 'retry' })
    loop.start({ state: [], effects: [] })
    loop.feed({ kind: 'spawned' })
    expect(loop.state()).toEqual(['retry', 'spawned', 'due'])
    expect(order).toEqual(['spawn', 'kill'])
  })

  test('a handler that throws is reported and the rest still run', () => {
    const errors: string[] = []
    const ran: string[] = []
    const loop = createLoop<Seen>({
      step,
      run: (effect) => {
        if (effect.kind === 'spawn') throw new Error('boom')
        ran.push(effect.kind)
      },
      clock: () => 0,
      onError: (effect, error) => errors.push(`${effect.kind}: ${String(error)}`),
    })
    loop.start({ state: [], effects: [] })
    loop.feed({ kind: 'spawned' })
    expect(errors).toEqual(['spawn: Error: boom'])
    expect(ran).toEqual(['kill'])
  })
})
