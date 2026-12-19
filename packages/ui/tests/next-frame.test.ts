/**
 * Coalesced next-frame scheduling (`next-frame.ts`): verifies that hidden windows falling back
 * to the timeout cancel the pending animation frame instead of accumulating rAF closures, and
 * that normal frames cancel the fallback timer and run the callback once.
 */
import { afterEach, expect, test } from 'bun:test'

import { nextFrame } from '../src/lib/next-frame.ts'

const real = {
  raf: globalThis.requestAnimationFrame,
  cancel: globalThis.cancelAnimationFrame,
  timer: globalThis.setTimeout,
  clear: globalThis.clearTimeout,
}

afterEach(() => {
  globalThis.requestAnimationFrame = real.raf
  globalThis.cancelAnimationFrame = real.cancel
  globalThis.setTimeout = real.timer
  globalThis.clearTimeout = real.clear
})

test('cancels the pending animation frame when the hidden-window timeout fires first', () => {
  let nextId = 10
  const cancelled: number[] = []
  const timers: (() => void)[] = []
  globalThis.requestAnimationFrame = () => {
    nextId += 1
    return nextId
  }
  globalThis.cancelAnimationFrame = (id: number) => {
    cancelled.push(id)
  }
  globalThis.setTimeout = ((fn: () => void) => (timers.push(fn), 1)) as typeof setTimeout
  globalThis.clearTimeout = () => undefined

  let runs = 0
  nextFrame(() => (runs += 1))
  nextFrame(() => (runs += 1))
  for (const fire of timers.splice(0)) fire()

  expect(runs).toBe(2)
  expect(cancelled).toEqual([11, 12])
})

test('clears the fallback timer and runs once when the animation frame arrives first', () => {
  const frames: FrameRequestCallback[] = []
  const cleared: unknown[] = []
  globalThis.requestAnimationFrame = (fn: FrameRequestCallback) => {
    frames.push(fn)
    return 7
  }
  globalThis.cancelAnimationFrame = () => undefined
  globalThis.setTimeout = (() => 99) as unknown as typeof setTimeout
  globalThis.clearTimeout = (id) => {
    cleared.push(id)
  }

  let runs = 0
  nextFrame(() => (runs += 1))
  for (const frame of frames.splice(0)) frame(0)

  expect(runs).toBe(1)
  expect(cleared).toEqual([99])
})
