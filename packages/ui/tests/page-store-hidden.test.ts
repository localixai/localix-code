/**
 * The page's store in a window that draws no frames (hidden, or wholly behind other windows: the
 * system gives its page no animation frame): what the host sends still reaches the store's
 * listeners, the ones that do not draw too (the system's notices, the window's title, the Mac's
 * engine following the app's account), each change told, never held for a frame that may not come
 * (TERM-150, finding 19; AGENTS.md, "Nothing waits for a chance redraw").
 */
import { afterEach, expect, test } from 'bun:test'

import { createPageStore } from '../src/page/store.ts'

const real = { frame: globalThis.requestAnimationFrame, timer: globalThis.setTimeout }
afterEach(() => {
  globalThis.requestAnimationFrame = real.frame
  globalThis.setTimeout = real.timer
})

/** Runs what `list` holds now, in order. */
const all = (list: (() => void)[]) => {
  for (const run of list.splice(0)) run()
}

/** The window's clock: the frames asked for and the timers set, each run when the test says. */
function clock() {
  const frames: (() => void)[] = []
  const timers: (() => void)[] = []
  globalThis.requestAnimationFrame = (run: FrameRequestCallback) => (frames.push(() => run(0)), 1)
  globalThis.setTimeout = ((run: () => void) => (timers.push(run), 1)) as typeof setTimeout
  return { frames: () => all(frames), timers: () => all(timers) }
}

const store = () => createPageStore({ post: () => undefined, saved: null, save: () => undefined })

test('a window that draws no frame still tells its listeners what the host sent', () => {
  const time = clock()
  const page = store()
  let told = 0
  page.subscribe(() => (told += 1))
  page.receive({ type: 'ops', ops: [{ op: 'favourites', favourites: ['a'] }] })
  page.receive({ type: 'ops', ops: [{ op: 'favourites', favourites: ['a', 'b'] }] })
  // No frame comes: the time a frame is waited for runs out.
  time.timers()
  expect(told).toBe(1)
  expect(page.snapshot().view.favourites).toEqual(['a', 'b'])
})

test('a window that draws is told once a frame, and once only', () => {
  const time = clock()
  const page = store()
  let told = 0
  page.subscribe(() => (told += 1))
  page.receive({ type: 'ops', ops: [{ op: 'favourites', favourites: ['a'] }] })
  page.receive({ type: 'ops', ops: [{ op: 'favourites', favourites: ['b'] }] })
  expect(told).toBe(0)
  time.frames()
  expect(told).toBe(1)
  time.timers()
  expect(told).toBe(1)
})
