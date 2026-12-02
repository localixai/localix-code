/**
 * The loop between the host and the core: every event goes through `step` in the order it came,
 * and every effect it returns is carried out before the next event is stepped. An effect that
 * feeds an event while the loop is busy (a handler answering at once) only queues it, so `step`
 * is never entered twice. Events fed before `start` wait for it. A handler that throws is
 * reported and the loop goes on.
 */
import type { Effect, HostEvent, Stepped } from '@localix-code/core'

export interface LoopOptions<S> {
  readonly step: (state: S, event: HostEvent, now: number) => Stepped<S>
  readonly run: (effect: Effect) => void
  readonly clock: () => number
  readonly onError: (effect: Effect, error: unknown) => void
}

export interface Loop<S> {
  /** Carries out the effects `init` returned; called once, after the handlers exist. */
  start(first: Stepped<S>): void
  feed(event: HostEvent): void
  state(): S | null
}

export function createLoop<S>(options: LoopOptions<S>): Loop<S> {
  let current: S | null = null
  let busy = false
  const queue: HostEvent[] = []

  const carryOut = (effects: readonly Effect[]): void => {
    for (const effect of effects) {
      try {
        options.run(effect)
      } catch (error) {
        options.onError(effect, error)
      }
    }
  }

  const drain = (): void => {
    if (busy) return
    busy = true
    try {
      for (let state = current; state !== null && queue.length > 0; state = current) {
        const event = queue.shift()
        if (event === undefined) break
        const next = options.step(state, event, options.clock())
        current = next.state
        carryOut(next.effects)
      }
    } finally {
      busy = false
    }
  }

  return {
    start(first) {
      busy = true
      current = first.state
      try {
        carryOut(first.effects)
      } finally {
        busy = false
      }
      drain()
    },
    feed(event) {
      queue.push(event)
      drain()
    },
    state: () => current,
  }
}
