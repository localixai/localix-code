/**
 * The host's loop and its page hub: events stepped in order, one at a time even when an effect
 * feeds one back, none lost before `start`, a failing handler reported without stopping the
 * loop; core posts only to ready pages, host posts waiting for `ready` (even before the page
 * exists) and sent after the core's snapshot.
 */
import { describe, expect, test } from 'bun:test'

import type { HostMessage, ViewId } from '@localix-code/contracts'
import { viewId } from '@localix-code/contracts'
import type { Effect, HostEvent, Stepped } from '@localix-code/core'

import { createLoop } from '../src/host-loop.ts'
import { ViewHub } from '../src/webview/view-hub.ts'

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

function id(raw: string): ViewId {
  const made = viewId(raw)
  if (made === null) throw new Error('view id')
  return made
}

describe('ViewHub', () => {
  const route: HostMessage = { type: 'route', route: { kind: 'home' } }
  const ops: HostMessage = { type: 'ops', ops: [] }

  test('core posts reach only ready pages; host posts wait and follow the snapshot', () => {
    const hub = new ViewHub()
    const got: HostMessage[] = []
    hub.add(id('a'), { post: (message) => got.push(message) })
    hub.postFromCore(null, ops)
    hub.postFromHost(id('a'), route)
    expect(got).toEqual([])
    hub.markReady(id('a'), () => hub.postFromCore(id('a'), ops))
    expect(got).toEqual([ops, route])
  })

  test('a host post to a page not yet created waits for it', () => {
    const hub = new ViewHub()
    const got: HostMessage[] = []
    hub.postFromHost(id('sidebar'), { type: 'focus' })
    hub.add(id('sidebar'), { post: (message) => got.push(message) })
    hub.markReady(id('sidebar'), () => undefined)
    expect(got).toEqual([{ type: 'focus' }])
  })

  test('a post to one page skips the others; a removed page gets nothing', () => {
    const hub = new ViewHub()
    const a: HostMessage[] = []
    const b: HostMessage[] = []
    hub.add(id('a'), { post: (message) => a.push(message) })
    hub.add(id('b'), { post: (message) => b.push(message) })
    hub.markReady(id('a'), () => undefined)
    hub.markReady(id('b'), () => undefined)
    hub.postFromCore(id('b'), ops)
    hub.remove(id('b'))
    hub.postFromCore(null, ops)
    expect(a).toEqual([ops])
    expect(b).toEqual([ops])
  })
})
