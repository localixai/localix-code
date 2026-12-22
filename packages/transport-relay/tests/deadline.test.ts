/**
 * How long a page waits for an answer of its relay or its session service
 * (`browser/deadline.ts`): a caller's cancel passes through with its reason, whether it came
 * before the ask or during it; the wait's end cancels the ask; and an ask that is over leaves
 * neither its timer nor its listener behind.
 */
import { expect, spyOn, test } from 'bun:test'

import {
  combineSignal,
  HTTP_TIMEOUT_MS,
  timeoutSignal,
  WATCH_TIMEOUT_MS,
} from '../src/browser/deadline.ts'

test('a cancel that came before the ask cancels it at once, with its reason', () => {
  const caller = new AbortController()
  caller.abort('left')
  const bound = combineSignal(caller.signal, WATCH_TIMEOUT_MS)
  expect(bound.signal.aborted).toBe(true)
  expect(bound.signal.reason).toBe('left')
  bound.clear()
})

test('a cancel during the ask cancels it with its reason; one after it is over does not', () => {
  const caller = new AbortController()
  const [during, over] = [
    combineSignal(caller.signal, WATCH_TIMEOUT_MS),
    combineSignal(caller.signal, WATCH_TIMEOUT_MS),
  ]
  over.clear()
  caller.abort('left')
  expect(during.signal.reason).toBe('left')
  expect(over.signal.aborted).toBe(false)
  during.clear()
})

test("the wait's end cancels the ask, and the caller's own signal stays as it was", async () => {
  const caller = new AbortController()
  const bound = combineSignal(caller.signal, 0)
  await new Promise((ended) => bound.signal.addEventListener('abort', ended))
  expect((bound.signal.reason as Error).message).toBe('timed out')
  expect(caller.signal.aborted).toBe(false)
})

test('a short ask waits ten seconds, and has no deadline where the browser can give none', () => {
  const timeout = spyOn(AbortSignal, 'timeout')
  try {
    expect(timeoutSignal()?.aborted).toBe(false)
    expect(timeout).toHaveBeenCalledWith(HTTP_TIMEOUT_MS)
  } finally {
    timeout.mockRestore()
  }
  const own = Object.getOwnPropertyDescriptor(AbortSignal, 'timeout')
  Object.defineProperty(AbortSignal, 'timeout', { configurable: true, value: undefined })
  try {
    expect(timeoutSignal()).toBeUndefined()
  } finally {
    if (own) Object.defineProperty(AbortSignal, 'timeout', own)
  }
  expect([HTTP_TIMEOUT_MS, WATCH_TIMEOUT_MS]).toEqual([10_000, 75_000])
})
