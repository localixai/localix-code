/**
 * The worker's connection for the machine's browser, tried again: a localixd too old to serve one is
 * asked again after a wait, and at once when a panel says it reached localixd, but never beside a
 * try under way.
 */
import { afterEach, beforeEach, expect, jest, test } from 'bun:test'

import { REACHED } from '../src/reached.ts'

/** An answer to `initialize` of a daemon that says nothing of a browser. */
const OLD = { protocolVersion: 2, capabilities: {}, info: { name: 'localixd', version: '0.1.0' } }
const HELLO = { hello: { home: '/Users/me', chats: '/Users/me/chats', version: '0.1.0' } }

const real = (globalThis as { chrome?: unknown }).chrome
/** The localixds started, and whether each was closed again. */
let started: { closed: boolean }[] = []
let told: ((message: unknown) => void) | null = null

/** A localixd as Chrome starts it: its hello, then its answer to the one request it is sent. */
function oldDaemon() {
  const run = { closed: false }
  started.push(run)
  const heard: ((message: unknown) => void)[] = []
  const say = (message: unknown) => queueMicrotask(() => heard[0]?.(message))
  return {
    postMessage: ({ text }: { readonly text: string }) => {
      const { id } = JSON.parse(text) as { readonly id: unknown }
      const answer = JSON.stringify({ jsonrpc: '2.0', id, result: OLD })
      say({ text: answer, more: false })
    },
    disconnect: () => void (run.closed = true),
    onMessage: {
      addListener: (listen: (message: unknown) => void) => {
        heard.push(listen)
        say(HELLO)
      },
    },
    onDisconnect: { addListener: () => undefined },
  }
}

/** An event of Chrome's that never comes. */
const event = { addListener: () => undefined, removeListener: () => undefined }

let serveWhileRunning: () => void
beforeEach(async () => {
  started = []
  ;(globalThis as { chrome?: unknown }).chrome = {
    debugger: { onEvent: event, onDetach: event },
    tabs: { onRemoved: event, onUpdated: event, onCreated: event },
    webNavigation: { onCreatedNavigationTarget: event },
    runtime: {
      connectNative: oldDaemon,
      onMessage: { addListener: (listen: typeof told) => void (told = listen) },
    },
  }
  // The hands listen to Chrome as they are loaded.
  ;({ serveWhileRunning } = await import('../src/machine/worker.ts'))
  jest.useFakeTimers()
})
afterEach(() => {
  jest.useRealTimers()
  ;(globalThis as { chrome?: unknown }).chrome = real
})

/** The try `nth` came to its end, and the wait after it has begun. */
const over = async (nth: number) => {
  // By promises alone: the clock is the test's.
  for (let turn = 0; turn < 1_000; turn++) await Promise.resolve()
  expect(started.map(({ closed }) => closed)).toEqual(Array.from({ length: nth }, () => true))
}

test('a localixd with no browser to serve is asked again, waiting longer each time', async () => {
  serveWhileRunning()
  await over(1)
  jest.advanceTimersByTime(2_000)
  await over(2)
  jest.advanceTimersByTime(2_000)
  expect(started).toHaveLength(2)
  jest.advanceTimersByTime(2_000)
  await over(3)
})

test('a panel that reached localixd has it asked at once, and once', async () => {
  serveWhileRunning()
  // The first try is under way: a second beside it would serve twice.
  told?.(REACHED)
  expect(started).toHaveLength(1)
  await over(1)
  told?.('something else')
  expect(started).toHaveLength(1)
  told?.(REACHED)
  expect(started).toHaveLength(2)
  await over(2)
  // The wait it took the place of is over with it, and the next is the first again.
  jest.advanceTimersByTime(1_999)
  expect(started).toHaveLength(2)
  jest.advanceTimersByTime(1)
  await over(3)
})
